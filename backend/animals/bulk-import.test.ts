import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import type { Prisma } from "@prisma/client";
import { Prisma as PrismaRuntime } from "@prisma/client";
import { ACTIVE_IDENTIFIER_INDEX, isActiveIdentifierUniqueViolation } from "@/backend/animals/identifier-constraint";
import { animalRegistrationSchema } from "@/backend/animals/animal-registration-schema";
import { confirmationFailureResult } from "@/backend/animals/bulk-import-outcome";
import { createCsvAnimalTemplate as getCsvTemplate, createXlsxAnimalTemplate as getXlsxTemplate } from "@/backend/animals/template-responses";
import { animalCodeKey, animalImportColumns, MAX_XLSX_ENTRY_BYTES, parseAnimalImportFile, validateAnimalImportRows, type AnimalImportRaw } from "@/backend/animals/bulk-import";

const headers = animalImportColumns.map((column) => column.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()));
const rawRow = (overrides: Partial<AnimalImportRaw> = {}): AnimalImportRaw => ({
  animal_code: "HF-001", animal_name: "Daisy", sex: "FEMALE", breed: "Holstein", date_of_birth: "2024-01-10", date_acquired: "",
  source: "BORN_ON_FARM", status: "ACTIVE", color: "Black and white", identifier_type: "EAR_TAG", identifier_value: "TAG-001",
  dam_animal_code: "", sire_animal_code: "", notes: "", ...overrides,
});

function mockDatabase(options: { animals?: { id: string; animalCode: string; sex: "FEMALE" | "MALE" }[]; identifiers?: { identifierType: "EAR_TAG"; value: string }[]; breeds?: { id: string; name: string; isActive?: boolean }[] } = {}) {
  const farms: string[] = [];
  const breedFilters: { farmId: string; isActive?: boolean }[] = [];
  const database = {
    animal: { findMany: async ({ where }: { where: { farmId: string } }) => { farms.push(where.farmId); return options.animals ?? []; } },
    animalIdentifier: { findMany: async ({ where }: { where: { farmId: string } }) => { farms.push(where.farmId); return options.identifiers ?? []; } },
    breed: { findMany: async ({ where }: { where: { farmId: string; isActive?: boolean } }) => {
      farms.push(where.farmId);
      breedFilters.push(where);
      const candidates = options.breeds ?? [{ id: "breed-1", name: "Holstein", isActive: true }];
      return where.farmId === "farm-a" ? candidates.filter((breed) => where.isActive !== true || breed.isActive !== false) : [];
    } },
  };
  return { database: database as unknown as Prisma.TransactionClient, farms, breedFilters };
}

export async function runBulkImportTests() {
  let passed = 0;
  const run = async (name: string, test: () => Promise<void>) => { await test(); passed++; console.log(`PASS ${name}`); };

  await run("parse valid CSV including template instruction comments", async () => {
    const csv = `# instructions\r\n# date format YYYY-MM-DD\r\n${headers.join(",")}\r\nHF-001,Daisy,FEMALE,Holstein,2024-01-10,,BORN_ON_FARM,ACTIVE,"Black and white",EAR_TAG,TAG-001,,,\r\n`;
    const parsed = await parseAnimalImportFile(new File([csv], "animals.csv", { type: "text/csv" }));
    assert.equal(parsed.fileType, "CSV");
    assert.equal(parsed.rows.length, 1);
    assert.equal(parsed.rows[0].rowNumber, 4);
    assert.equal(parsed.rows[0].raw.animal_code, "HF-001");
  });

  await run("templates contain headers and instructions but no importable sample animals", async () => {
    const csvResponse = getCsvTemplate();
    const csv = await csvResponse.text();
    assert.match(csv, /Animal Code/);
    assert.match(csv, /Fill in one animal per row/);
    assert.doesNotMatch(csv, /SAMPLE-DELETE-ME|Example calf|SAMPLE-TAG-DELETE-ME/);
    await assert.rejects(() => parseAnimalImportFile(new File([csv], "template.csv")), /No animal data rows/);

    const xlsxResponse = await getXlsxTemplate();
    const xlsxBytes = await xlsxResponse.arrayBuffer();
    await assert.rejects(() => parseAnimalImportFile(new File([xlsxBytes], "template.xlsx")), /No animal data rows/);
  });

  await run("shared animal schema enforces birth and acquisition chronology", async () => {
    const base = {
      animalCode: "DATE-001", sex: "FEMALE" as const, source: "OTHER" as const,
      dateOfBirth: "2024-05-10", dateAcquired: "2024-05-09",
    };
    const reversed = animalRegistrationSchema.safeParse(base);
    assert.equal(reversed.success, false);
    if (!reversed.success) {
      assert.equal(reversed.error.issues.some((issue) => issue.path[0] === "dateAcquired" && /earlier than date of birth/i.test(issue.message)), true);
    }
    assert.equal(animalRegistrationSchema.safeParse({ ...base, dateAcquired: "2024-05-10" }).success, true);
    assert.equal(animalRegistrationSchema.safeParse({ ...base, dateAcquired: undefined }).success, true);
  });

  await run("bulk rows apply the shared chronology rule", async () => {
    const { database } = mockDatabase();
    const [checked] = await validateAnimalImportRows("farm-a", [
      { rowNumber: 2, raw: rawRow({ date_of_birth: "2024-05-10", date_acquired: "2024-05-09" }) },
    ], database);
    assert.equal(checked.issues.some((issue) => /dateAcquired: Acquisition date cannot be earlier than date of birth/i.test(issue.message)), true);
    assert.equal(checked.input, undefined);
  });

  await run("uncertain confirmation results are reconciled without claiming rollback", async () => {
    const completed = confirmationFailureResult({ status: "COMPLETED", importedRows: 7, invalidRows: 2 });
    assert.equal(completed.success, true);
    assert.equal(completed.importedRows, 7);
    assert.equal(completed.skippedRows, 2);
    assert.match(completed.message, /completed and was saved/i);

    for (const snapshot of ["unavailable", null] as const) {
      const uncertain = confirmationFailureResult(snapshot);
      assert.equal(uncertain.success, false);
      assert.match(uncertain.message, /could not be verified|could not be established/i);
      assert.doesNotMatch(uncertain.message, /rolled back|no import changes were saved/i);
    }
  });

  await run("parse valid Excel workbook and Excel date cells", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Animals");
    sheet.addRow(headers);
    sheet.addRow(["HF-002", "Molly", "FEMALE", "Holstein", new Date(Date.UTC(2023, 5, 4)), "", "PURCHASED", "ACTIVE", "", "", "", "", "", ""]);
    const data = await workbook.xlsx.writeBuffer();
    const parsed = await parseAnimalImportFile(new File([data], "animals.xlsx"));
    assert.equal(parsed.fileType, "XLSX");
    assert.equal(parsed.rows[0].raw.date_of_birth, "2023-06-04");
  });

  await run("reject empty files, invalid extensions, missing columns, and formula cells", async () => {
    await assert.rejects(() => parseAnimalImportFile(new File([], "empty.csv")), /empty/i);
    await assert.rejects(() => parseAnimalImportFile(new File(["hello"], "animals.txt")), /\.xlsx or \.csv/i);
    await assert.rejects(() => parseAnimalImportFile(new File(["Animal Name\nDaisy"], "animals.csv")), /Missing required column/i);
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Animals");
    sheet.addRow(headers);
    sheet.addRow(["HF-003", "", "FEMALE"]);
    sheet.getCell("D2").value = { formula: "1+1" };
    const bytes = await workbook.xlsx.writeBuffer();
    await assert.rejects(() => parseAnimalImportFile(new File([bytes], "formula.xlsx")), /Formula/i);
  });

  await run("reject an Excel archive with an excessive declared expansion size", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("Animals").addRow(headers);
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    assert.ok(end >= 0);
    const centralDirectoryOffset = view.getUint32(end + 16, true);
    assert.equal(view.getUint32(centralDirectoryOffset, true), 0x02014b50);
    view.setUint32(centralDirectoryOffset + 24, MAX_XLSX_ENTRY_BYTES + 1, true);
    await assert.rejects(() => parseAnimalImportFile(new File([bytes], "oversized-expanded.xlsx")), /per-entry expansion limit/i);
  });

  await run("reject sparse row and column worksheet dimensions before row iteration", async () => {
    const rowsWorkbook = new ExcelJS.Workbook();
    const rowsSheet = rowsWorkbook.addWorksheet("Animals");
    rowsSheet.addRow(headers);
    rowsSheet.getRow(10_002).getCell(1).value = "HF-TOO-FAR";
    const rowsBytes = await rowsWorkbook.xlsx.writeBuffer();
    await assert.rejects(() => parseAnimalImportFile(new File([rowsBytes], "sparse-rows.xlsx")), /10,000-row.*64-column limits/i);

    const columnsWorkbook = new ExcelJS.Workbook();
    const columnsSheet = columnsWorkbook.addWorksheet("Animals");
    columnsSheet.addRow(headers);
    columnsSheet.getRow(1).getCell(65).value = "Sparse extra column";
    columnsSheet.addRow(["HF-TOO-WIDE", "", "FEMALE"]);
    const columnsBytes = await columnsWorkbook.xlsx.writeBuffer();
    await assert.rejects(() => parseAnimalImportFile(new File([columnsBytes], "sparse-columns.xlsx")), /10,000-row.*64-column limits/i);
  });

  await run("validate bad dates and invalid farm breeds per row", async () => {
    const { database } = mockDatabase();
    const checked = await validateAnimalImportRows("farm-a", [
      { rowNumber: 2, raw: rawRow({ date_of_birth: "2024-02-30" }) },
      { rowNumber: 3, raw: rawRow({ animal_code: "HF-003", breed: "Unknown" }) },
    ], database);
    assert.match(checked[0].issues.map((issue) => issue.message).join(" "), /dateOfBirth/i);
    assert.match(checked[1].issues.map((issue) => issue.message).join(" "), /not an active breed/i);
  });

  await run("inactive breeds are not accepted for new bulk registrations", async () => {
    const { database, breedFilters } = mockDatabase({ breeds: [{ id: "inactive-breed", name: "Holstein", isActive: false }] });
    const [checked] = await validateAnimalImportRows("farm-a", [{ rowNumber: 2, raw: rawRow() }], database);
    assert.equal(breedFilters[0].isActive, true, "bulk validation queries only active farm breeds");
    assert.match(checked.issues.map((issue) => issue.message).join(" "), /not an active breed/i);
    assert.equal(checked.input, undefined);
  });

  await run("reject ambiguous case-insensitive breed matches", async () => {
    const { database } = mockDatabase({ breeds: [{ id: "breed-a", name: "Holstein" }, { id: "breed-b", name: "HOLSTEIN" }] });
    const [checked] = await validateAnimalImportRows("farm-a", [{ rowNumber: 2, raw: rawRow() }], database);
    assert.match(checked.issues.map((issue) => issue.message).join(" "), /matches multiple active breeds/i);
    assert.equal(checked.input, undefined);
  });

  await run("classify duplicate codes and identifiers within the upload", async () => {
    const { database } = mockDatabase();
    const checked = await validateAnimalImportRows("farm-a", [
      { rowNumber: 2, raw: rawRow() },
      { rowNumber: 3, raw: rawRow({ animal_code: "HF-001", identifier_value: "TAG-002" }) },
      { rowNumber: 4, raw: rawRow({ animal_code: "HF-004", identifier_value: "TAG-001" }) },
    ], database);
    assert.equal(checked[0].issues.some((issue) => issue.category === "duplicate"), true);
    assert.equal(checked[1].issues.some((issue) => issue.category === "duplicate"), true);
    assert.equal(checked[2].issues.some((issue) => issue.category === "duplicate"), true);
  });

  await run("reject codes and identifiers already in use on the farm", async () => {
    const { database } = mockDatabase({
      animals: [{ id: "animal-existing", animalCode: "HF-001", sex: "FEMALE" }],
      identifiers: [{ identifierType: "EAR_TAG", value: "TAG-001" }],
    });
    const checked = await validateAnimalImportRows("farm-a", [{ rowNumber: 2, raw: rawRow() }], database);
    assert.equal(checked[0].issues.filter((issue) => issue.category === "duplicate").length, 2);
  });

  await run("reject missing, self-referential and wrong-sex parentage", async () => {
    const { database } = mockDatabase({ animals: [{ id: "sire-1", animalCode: "MALE-1", sex: "MALE" }] });
    const checked = await validateAnimalImportRows("farm-a", [
      { rowNumber: 2, raw: rawRow({ dam_animal_code: "MISSING" }) },
      { rowNumber: 3, raw: rawRow({ animal_code: "HF-003", dam_animal_code: "HF-003" }) },
      { rowNumber: 4, raw: rawRow({ animal_code: "HF-004", dam_animal_code: "MALE-1" }) },
    ], database);
    assert.match(checked[0].issues.map((issue) => issue.message).join(" "), /not found/i);
    assert.match(checked[1].issues.map((issue) => issue.message).join(" "), /own parent/i);
    assert.match(checked[2].issues.map((issue) => issue.message).join(" "), /dam must be female/i);
  });

  await run("reject cyclic parentage among imported animals", async () => {
    const { database } = mockDatabase();
    const checked = await validateAnimalImportRows("farm-a", [
      { rowNumber: 2, raw: rawRow({ animal_code: "CALF-1", dam_animal_code: "CALF-2" }) },
      { rowNumber: 3, raw: rawRow({ animal_code: "CALF-2", dam_animal_code: "CALF-1" }) },
    ], database);
    assert.ok(checked.every((row) => row.issues.some((issue) => /cycle/i.test(issue.message))));
  });

  await run("keep case-distinct animal codes mapped to different IDs and resolve parents exactly", async () => {
    const { database } = mockDatabase();
    const checked = await validateAnimalImportRows("farm-a", [
      { rowNumber: 2, raw: rawRow({ animal_code: "HF-001", sex: "MALE", identifier_value: "TAG-UPPER" }) },
      { rowNumber: 3, raw: rawRow({ animal_code: "hf-001", sex: "FEMALE", identifier_value: "TAG-LOWER" }) },
      { rowNumber: 4, raw: rawRow({ animal_code: "CALF-001", dam_animal_code: "hf-001", identifier_type: "", identifier_value: "" }) },
    ], database);
    assert.equal(checked.every((row) => row.issues.length === 0), true);
    assert.equal(animalCodeKey("HF-001") === animalCodeKey("hf-001"), false);
    const ids = new Map([[animalCodeKey("HF-001"), "animal-upper"], [animalCodeKey("hf-001"), "animal-lower"]]);
    assert.notEqual(ids.get(animalCodeKey("HF-001")), ids.get(animalCodeKey("hf-001")));
    assert.equal(checked[2].input?.damAnimalCode, "hf-001");
  });

  await run("scope every validation lookup to the server-provided farm", async () => {
    const { database, farms } = mockDatabase();
    await validateAnimalImportRows("farm-a", [{ rowNumber: 2, raw: rawRow() }], database);
    assert.ok(farms.length >= 1);
    assert.ok(farms.every((farmId) => farmId === "farm-a"));
  });

  await run("classify only the active identifier unique index as the expected race", async () => {
    const knownError = (target: string | string[]) => new PrismaRuntime.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002", clientVersion: "unit-test", meta: { target },
    });
    assert.equal(isActiveIdentifierUniqueViolation(knownError(ACTIVE_IDENTIFIER_INDEX)), true);
    assert.equal(isActiveIdentifierUniqueViolation(knownError(["farmId", "identifierType", "lower(value)"])), true);
    assert.equal(isActiveIdentifierUniqueViolation(knownError(["animalCode"])), false);
    assert.equal(isActiveIdentifierUniqueViolation(knownError(["identifierType"])), false);
    assert.equal(isActiveIdentifierUniqueViolation(knownError("some_identifier_other_key")), false);
  });

  console.log(`Passed ${passed} bulk import tests.`);
}
