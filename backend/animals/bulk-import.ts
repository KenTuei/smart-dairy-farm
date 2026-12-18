import "server-only";

import { AnimalStatus, ImportFileType, Prisma } from "@prisma/client";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { inflateRawSync } from "node:zlib";
import { animalRegistrationSchema, animalSexOptions, animalSourceOptions, animalStatusOptions, identifierTypeOptions } from "@/backend/animals/animal-registration-schema";
import { prisma } from "@/backend/db/prisma";

export const MAX_IMPORT_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 10_000;
// Workbook preflight limits: at most 32 MB expanded total, 16 MB per ZIP entry,
// 512 ZIP entries, 10,000 data rows, and 64 worksheet columns.
export const MAX_XLSX_UNCOMPRESSED_BYTES = 32 * 1024 * 1024;
export const MAX_XLSX_ENTRY_BYTES = 16 * 1024 * 1024;
export const MAX_XLSX_ZIP_ENTRIES = 512;
export const MAX_XLSX_WORKSHEET_COLUMNS = 64;

export const animalImportColumns = [
  "animal_code", "animal_name", "sex", "breed", "date_of_birth", "date_acquired",
  "source", "status", "color", "identifier_type", "identifier_value", "dam_animal_code",
  "sire_animal_code", "notes",
] as const;

export type AnimalImportRaw = Record<(typeof animalImportColumns)[number], string>;
export type AnimalImportInput = {
  rowNumber: number;
  raw: AnimalImportRaw;
  animalCode: string;
  name?: string;
  sex: (typeof animalSexOptions)[number];
  breedId: string | null;
  dateOfBirth?: string;
  dateAcquired?: string;
  source: (typeof animalSourceOptions)[number];
  status: AnimalStatus;
  color?: string;
  notes?: string;
  identifierType?: (typeof identifierTypeOptions)[number];
  identifierValue?: string;
  damAnimalCode?: string;
  sireAnimalCode?: string;
};
export type RowIssue = { category: "invalid" | "duplicate"; message: string };
export type CheckedImportRow = { rowNumber: number; raw: AnimalImportRaw; input?: AnimalImportInput; issues: RowIssue[] };

const requiredColumns = ["animal_code", "sex"] as const;
const blankRaw = (): AnimalImportRaw => Object.fromEntries(animalImportColumns.map((column) => [column, ""])) as AnimalImportRaw;
const trim = (value: unknown) => typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
const enumToken = (value: string) => value.trim().toUpperCase().replace(/[\s-]+/g, "_");
export const animalCodeKey = (value: string) => value.trim();
const nameKey = (value: string) => value.trim().toLocaleLowerCase("en");
const identifierKey = (type: string, value: string) => `${type}\u0000${value.trim().toLocaleLowerCase("en")}`;

function headerKey(value: unknown) {
  return trim(value).toLowerCase().replace(/[\s-]+/g, "_");
}

function requireColumns(headers: unknown[]) {
  const keys = new Set(headers.map(headerKey));
  const missing = requiredColumns.filter((column) => !keys.has(column));
  if (missing.length) throw new Error(`Missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}. Download a fresh template for the expected columns.`);
}

function cellText(value: ExcelJS.CellValue, dateColumn: boolean) {
  if (value == null) return "";
  if (value instanceof Date) return dateColumn ? value.toISOString().slice(0, 10) : value.toISOString();
  if (typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) throw new Error("Formula cells are not accepted. Replace formulas with values and upload the file again.");
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("result" in value) return trim(value.result);
  }
  if (dateColumn && typeof value === "number" && Number.isFinite(value)) {
    const excelEpoch = Date.UTC(1899, 11, 30);
    return new Date(excelEpoch + value * 86_400_000).toISOString().slice(0, 10);
  }
  return String(value).trim();
}

function toRaw(headers: unknown[], values: unknown[], excel = false): AnimalImportRaw {
  const raw = blankRaw();
  headers.forEach((header, index) => {
    const key = headerKey(header) as (typeof animalImportColumns)[number];
    if (!(animalImportColumns as readonly string[]).includes(key)) return;
    const dateColumn = key === "date_of_birth" || key === "date_acquired";
    raw[key] = excel ? cellText(values[index] as ExcelJS.CellValue, dateColumn) : trim(values[index]);
  });
  return raw;
}

function nonEmpty(raw: AnimalImportRaw) {
  return animalImportColumns.some((column) => raw[column] !== "");
}

function validateXlsxArchive(bytes: Uint8Array) {
  if (bytes.length < 22) throw new Error("This .xlsx file has an invalid or incomplete ZIP directory.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minEnd = Math.max(0, bytes.length - 22 - 0xffff);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= minEnd; offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      const commentLength = view.getUint16(offset + 20, true);
      if (offset + 22 + commentLength === bytes.length) { endOffset = offset; break; }
    }
  }
  if (endOffset < 0) throw new Error("This .xlsx file has an invalid or incomplete ZIP directory.");

  const disk = view.getUint16(endOffset + 4, true);
  const directoryDisk = view.getUint16(endOffset + 6, true);
  const entriesOnDisk = view.getUint16(endOffset + 8, true);
  const entryCount = view.getUint16(endOffset + 10, true);
  const directorySize = view.getUint32(endOffset + 12, true);
  const directoryOffset = view.getUint32(endOffset + 16, true);
  if (disk !== 0 || directoryDisk !== 0 || entriesOnDisk !== entryCount || entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
    throw new Error("This workbook uses a multi-disk or ZIP64 format that cannot be safely imported.");
  }
  if (entryCount > MAX_XLSX_ZIP_ENTRIES || directoryOffset + directorySize > endOffset) {
    throw new Error(`This workbook exceeds the ${MAX_XLSX_ZIP_ENTRIES}-entry safety limit or has a malformed ZIP directory.`);
  }

  let offset = directoryOffset;
  let totalUncompressed = 0;
  const worksheetEntries: { name: string; compressedSize: number; uncompressedSize: number; compressionMethod: number; localOffset: number }[] = [];
  for (let entry = 0; entry < entryCount; entry++) {
    if (offset + 46 > endOffset || view.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("This workbook has a malformed ZIP directory entry.");
    }
    const flags = view.getUint16(offset + 8, true);
    const compressionMethod = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const recordLength = 46 + nameLength + extraLength + commentLength;
    if (offset + recordLength > endOffset || compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new Error("This workbook contains an invalid or ZIP64 entry.");
    }
    if (flags & 0x0001) throw new Error("Password-protected workbooks cannot be imported.");
    if (uncompressedSize > MAX_XLSX_ENTRY_BYTES) {
      throw new Error(`A workbook entry exceeds the ${MAX_XLSX_ENTRY_BYTES / (1024 * 1024)} MB per-entry expansion limit.`);
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_XLSX_UNCOMPRESSED_BYTES) {
      throw new Error(`The workbook expands beyond the ${MAX_XLSX_UNCOMPRESSED_BYTES / (1024 * 1024)} MB total safety limit.`);
    }
    const filename = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    if (filename.startsWith("xl/worksheets/") && /^xl\/worksheets\/sheet\d+\.xml$/i.test(filename)) {
      worksheetEntries.push({ name: filename, compressedSize, uncompressedSize, compressionMethod, localOffset: view.getUint32(offset + 42, true) });
    }
    offset += recordLength;
  }
  if (offset !== directoryOffset + directorySize) throw new Error("This workbook has an inconsistent ZIP directory size.");

  for (const entry of worksheetEntries) {
    if (entry.localOffset + 30 > bytes.length || view.getUint32(entry.localOffset, true) !== 0x04034b50) {
      throw new Error("This workbook has a malformed worksheet ZIP entry.");
    }
    const localNameLength = view.getUint16(entry.localOffset + 26, true);
    const localExtraLength = view.getUint16(entry.localOffset + 28, true);
    const dataOffset = entry.localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataOffset + entry.compressedSize;
    if (dataOffset < 0 || dataEnd > directoryOffset || dataEnd < dataOffset) throw new Error("This workbook has an invalid worksheet data range.");
    const compressed = bytes.subarray(dataOffset, dataEnd);
    let xml: Uint8Array;
    try {
      if (entry.compressionMethod === 0) xml = compressed;
      else if (entry.compressionMethod === 8) xml = inflateRawSync(compressed, { maxOutputLength: MAX_XLSX_ENTRY_BYTES });
      else throw new Error("unsupported compression");
    } catch {
      throw new Error("This workbook contains a malformed or unsupported worksheet ZIP entry.");
    }
    if (xml.byteLength !== entry.uncompressedSize) throw new Error("This workbook has an inconsistent worksheet expansion size.");
    const dimension = new TextDecoder().decode(xml).match(/<dimension\b[^>]*\bref="([A-Z]+\d+)(?::([A-Z]+\d+))?"/i);
    if (dimension) {
      const end = dimension[2] ?? dimension[1];
      const match = end.match(/^([A-Z]+)(\d+)$/i);
      if (match) {
        const column = [...match[1].toUpperCase()].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0);
        const row = Number(match[2]);
        if (row > MAX_IMPORT_ROWS + 1 || column > MAX_XLSX_WORKSHEET_COLUMNS) {
          throw new Error(`Worksheet “${entry.name}” exceeds the ${MAX_IMPORT_ROWS.toLocaleString()}-row and ${MAX_XLSX_WORKSHEET_COLUMNS}-column limits. Remove sparse or excess rows and columns.`);
        }
      }
    }
  }
}

export async function parseAnimalImportFile(file: File) {
  if (!(file instanceof File)) throw new Error("Choose an Excel or CSV file to upload.");
  if (!file.size) throw new Error("The selected file is empty.");
  if (file.size > MAX_IMPORT_FILE_BYTES) throw new Error("The file is larger than the 8 MB upload limit. Split it into smaller files and upload them separately.");

  const name = file.name.split(/[\\/]/).pop() ?? "animals";
  const extension = name.toLowerCase().split(".").pop();
  const bytes = new Uint8Array(await file.arrayBuffer());
  let fileType: ImportFileType;
  let rows: { rowNumber: number; raw: AnimalImportRaw }[];

  if (extension === "xlsx") {
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("This file does not contain a valid .xlsx workbook.");
    validateXlsxArchive(bytes);
    fileType = ImportFileType.XLSX;
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(bytes.buffer as ArrayBuffer);
    } catch {
      throw new Error("Excel could not read this workbook. Save it as .xlsx and upload it again.");
    }
    const sheet = workbook.getWorksheet("Animals") ?? workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 1) throw new Error("The workbook has no animal rows.");
    if (sheet.rowCount > MAX_IMPORT_ROWS + 1) {
      throw new Error(`The worksheet spans ${sheet.rowCount.toLocaleString()} rows. The maximum is ${MAX_IMPORT_ROWS.toLocaleString()} animal rows plus the header; remove sparse or excess rows.`);
    }
    if (sheet.columnCount > MAX_XLSX_WORKSHEET_COLUMNS) {
      throw new Error(`The worksheet spans too many columns. The maximum is ${MAX_XLSX_WORKSHEET_COLUMNS}; remove unused or sparse columns.`);
    }
    const headers = sheet.getRow(1).values as unknown[];
    requireColumns(headers.slice(1));
    rows = [];
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      const row = sheet.getRow(rowNumber);
      const values = Array.from({ length: Math.max(headers.length, row.cellCount + 1) }, (_, index) => {
        if (index === 0) return undefined;
        const cell = row.getCell(index);
        if (cell.type === ExcelJS.ValueType.Formula || cell.type === ExcelJS.ValueType.SharedString && typeof cell.value === "object" && cell.value !== null && ("formula" in cell.value || "sharedFormula" in cell.value)) {
          throw new Error(`Formula found on spreadsheet row ${rowNumber}. Replace it with a fixed value and upload again.`);
        }
        return cell.value;
      });
      const raw = toRaw(headers, values, true);
      if (nonEmpty(raw)) rows.push({ rowNumber, raw });
    }
  } else if (extension === "csv") {
    fileType = ImportFileType.CSV;
    let contents: string;
    try {
      contents = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
    } catch {
      throw new Error("The CSV must use UTF-8 text encoding.");
    }
    const csvLines = contents.split(/\r\n|\n|\r/);
    const headerOffset = csvLines.findIndex((line) => line.trim() && !line.trimStart().startsWith("#"));
    const parseContents = csvLines.slice(Math.max(headerOffset, 0)).join("\n");
    const result = Papa.parse<Record<string, string>>(parseContents, { header: true, skipEmptyLines: false, transformHeader: (header) => header.trim() });
    if (!result.meta.fields?.length) throw new Error("The CSV is empty or has no header row.");
    requireColumns(result.meta.fields);
    const meaningfulError = result.errors.find((error) => {
      const row = result.data[error.row];
      const hasData = row ? Object.values(row).some((value) => typeof value === "string" && value.trim().length > 0) : false;
      return hasData || error.code !== "TooFewFields";
    });
    if (meaningfulError) throw new Error(`CSV parsing failed at row ${headerOffset + meaningfulError.row + 2}: ${meaningfulError.message}`);
    rows = result.data.map((record, index) => ({ rowNumber: headerOffset + index + 2, raw: toRaw(result.meta.fields!, result.meta.fields!.map((field) => record[field])) })).filter(({ raw }) => nonEmpty(raw));
  } else {
    throw new Error("Choose an .xlsx or .csv file.");
  }

  if (!rows.length) throw new Error("No animal data rows were found. Add at least one row below the header.");
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`This file contains ${rows.length.toLocaleString()} rows, above the ${MAX_IMPORT_ROWS.toLocaleString()}-row per-file safety limit. Split it into smaller files; there is no total farm animal limit.`);
  return { name: name.slice(0, 255), fileType, rows };
}

function dateValue(value: string) {
  return value ? value : undefined;
}

export async function validateAnimalImportRows(
  farmId: string,
  inputRows: { rowNumber: number; raw: AnimalImportRaw }[],
  database: Prisma.TransactionClient = prisma,
): Promise<CheckedImportRow[]> {
  const shaped = inputRows.map(({ rowNumber, raw }) => {
    const sex = enumToken(raw.sex);
    const source = enumToken(raw.source || "OTHER");
    const status = enumToken(raw.status || "ACTIVE");
    const identifierType = enumToken(raw.identifier_type);
    const breedName = raw.breed.trim();
    const breedCandidate = breedName ? breedName : undefined;
    const registration = animalRegistrationSchema.safeParse({
      animalCode: raw.animal_code,
      name: raw.animal_name || undefined,
      sex,
      breedId: undefined,
      dateOfBirth: dateValue(raw.date_of_birth),
      dateAcquired: dateValue(raw.date_acquired),
      source,
      color: raw.color || undefined,
      notes: raw.notes || undefined,
      identifierType: identifierType || undefined,
      identifierValue: raw.identifier_value || undefined,
    });
    const issues: RowIssue[] = registration.success
      ? []
      : registration.error.issues.map((issue) => ({ category: "invalid" as const, message: `${String(issue.path[0] || "row")}: ${issue.message}` }));
    if (!animalStatusOptions.includes(status as (typeof animalStatusOptions)[number])) issues.push({ category: "invalid", message: `status: Use one of ${animalStatusOptions.join(", ")}.` });
    return { rowNumber, raw, registration, breedCandidate, status, issues };
  });

  const codeValues = [...new Set(shaped.flatMap((row) => [row.raw.animal_code, row.raw.dam_animal_code, row.raw.sire_animal_code].map((value) => value.trim()).filter(Boolean)))];
  const identifierValues = [...new Set(shaped.flatMap((row) => row.registration.success && row.registration.data.identifierType && row.registration.data.identifierValue
    ? [`${row.registration.data.identifierType}\u0000${row.registration.data.identifierValue}`] : []))];
  const breedValues = [...new Set(shaped.map((row) => row.breedCandidate).filter((value): value is string => Boolean(value)))];
  const [existingAnimals, existingIdentifiers, breeds] = await Promise.all([
    codeValues.length ? database.animal.findMany({ where: { farmId, animalCode: { in: codeValues } }, select: { id: true, animalCode: true, sex: true } }) : [],
    identifierValues.length ? database.animalIdentifier.findMany({
      where: { farmId, validTo: null, OR: identifierValues.map((item) => { const [identifierType, value] = item.split("\u0000"); return { identifierType: identifierType as (typeof identifierTypeOptions)[number], value: { equals: value, mode: "insensitive" as const } }; }) },
      select: { identifierType: true, value: true },
    }) : [],
    breedValues.length ? database.breed.findMany({ where: { farmId, isActive: true, name: { in: breedValues, mode: "insensitive" } }, select: { id: true, name: true } }) : [],
  ]);
  const animalByCode = new Map(existingAnimals.map((animal) => [animalCodeKey(animal.animalCode), animal]));
  const breedByName = new Map<string, string[]>();
  for (const breed of breeds) {
    const key = nameKey(breed.name);
    breedByName.set(key, [...(breedByName.get(key) ?? []), breed.id]);
  }
  const duplicateCodes = new Map<string, number[]>();
  const duplicateIdentifiers = new Map<string, number[]>();
  for (const row of shaped) {
    const key = animalCodeKey(row.raw.animal_code);
    if (key) duplicateCodes.set(key, [...(duplicateCodes.get(key) ?? []), row.rowNumber]);
    if (row.registration.success && row.registration.data.identifierType && row.registration.data.identifierValue) {
      const idKey = identifierKey(row.registration.data.identifierType, row.registration.data.identifierValue);
      duplicateIdentifiers.set(idKey, [...(duplicateIdentifiers.get(idKey) ?? []), row.rowNumber]);
    }
  }
  const existingIdentifierKeys = new Set(existingIdentifiers.map((identifier) => identifierKey(identifier.identifierType, identifier.value)));

  const checked = shaped.map((row) => {
    const reg = row.registration.success ? row.registration.data : null;
    const code = row.raw.animal_code.trim();
    const codeGroup = duplicateCodes.get(animalCodeKey(code)) ?? [];
    if (codeGroup.length > 1) row.issues.push({ category: "duplicate", message: `animal_code: Duplicate code also appears on spreadsheet row${codeGroup.length === 2 ? "" : "s"} ${codeGroup.filter((line) => line !== row.rowNumber).join(", ")}.` });
    else if (animalByCode.has(animalCodeKey(code))) row.issues.push({ category: "duplicate", message: "animal_code: This code is already registered on this farm." });
    let breedId: string | null = null;
    if (row.breedCandidate) {
      const matchingBreeds = breedByName.get(nameKey(row.breedCandidate)) ?? [];
      if (matchingBreeds.length === 1) breedId = matchingBreeds[0];
      else if (matchingBreeds.length > 1) row.issues.push({ category: "invalid", message: `breed: “${row.breedCandidate}” matches multiple active breeds with names that differ only by case. Rename the breeds or select an unambiguous name.` });
      else row.issues.push({ category: "invalid", message: `breed: “${row.breedCandidate}” is not an active breed on this farm.` });
    }
    if (reg?.identifierType && reg.identifierValue) {
      const idKey = identifierKey(reg.identifierType, reg.identifierValue);
      const idRows = duplicateIdentifiers.get(idKey) ?? [];
      if (idRows.length > 1) row.issues.push({ category: "duplicate", message: `identifier_value: Duplicate identifier also appears on spreadsheet row${idRows.length === 2 ? "" : "s"} ${idRows.filter((line) => line !== row.rowNumber).join(", ")}.` });
      else if (existingIdentifierKeys.has(idKey)) row.issues.push({ category: "duplicate", message: "identifier_value: This active identifier is already assigned on this farm." });
    }
    return { row, reg, breedId };
  });

  const byCode = new Map<string, typeof checked[number]>();
  for (const result of checked) {
    const key = animalCodeKey(result.row.raw.animal_code);
    if (key && !byCode.has(key)) byCode.set(key, result);
  }
  const resolveParent = (child: typeof checked[number], rawCode: string, label: "dam" | "sire") => {
    const parentCode = rawCode.trim();
    if (!parentCode) return;
    if (animalCodeKey(parentCode) === animalCodeKey(child.row.raw.animal_code)) {
      child.row.issues.push({ category: "invalid", message: `${label}: An animal cannot be its own parent.` });
      return;
    }
    const inBatch = byCode.get(animalCodeKey(parentCode));
    const existing = animalByCode.get(animalCodeKey(parentCode));
    if (inBatch && (duplicateCodes.get(animalCodeKey(parentCode))?.length ?? 0) > 1) {
      child.row.issues.push({ category: "invalid", message: `${label}: Parent code “${parentCode}” is ambiguous because it occurs more than once in this file.` });
      return;
    }
    if (inBatch && (inBatch.row.issues.length > 0 || !inBatch.reg)) {
      child.row.issues.push({ category: "invalid", message: `${label}: Parent row “${parentCode}” contains validation errors and cannot be imported as a parent.` });
      return;
    }
    if (!inBatch && !existing) {
      child.row.issues.push({ category: "invalid", message: `${label}: Animal code “${parentCode}” was not found in this file or on this farm.` });
      return;
    }
    const parentSex = inBatch?.reg?.sex ?? existing?.sex;
    if (label === "dam" && parentSex && parentSex !== "FEMALE") child.row.issues.push({ category: "invalid", message: "dam: The dam must be female." });
    if (label === "sire" && parentSex && parentSex !== "MALE") child.row.issues.push({ category: "invalid", message: "sire: The sire must be male." });
  };
  for (const result of checked) {
    resolveParent(result, result.row.raw.dam_animal_code, "dam");
    resolveParent(result, result.row.raw.sire_animal_code, "sire");
  }

  // Imported parentage must not form a loop, even if each individual parent code exists.
  const parentEdges = new Map<string, string[]>();
  for (const result of checked) {
    const child = animalCodeKey(result.row.raw.animal_code);
    const parents = [result.row.raw.dam_animal_code, result.row.raw.sire_animal_code].map(animalCodeKey).filter((key) => byCode.has(key));
    parentEdges.set(child, parents);
  }
  const cyclic = new Set<string>();
  const visited = new Set<string>();
  const active = new Set<string>();
  const visit = (code: string, trail: string[]) => {
    if (active.has(code)) { for (const member of trail.slice(trail.indexOf(code))) cyclic.add(member); return; }
    if (visited.has(code)) return;
    active.add(code);
    for (const parent of parentEdges.get(code) ?? []) visit(parent, [...trail, code]);
    active.delete(code);
    visited.add(code);
  };
  for (const code of parentEdges.keys()) visit(code, []);
  for (const result of checked) if (cyclic.has(animalCodeKey(result.row.raw.animal_code))) result.row.issues.push({ category: "invalid", message: "parentage: These imported parent relationships form a cycle." });

  // If a referenced import row became invalid during cycle checks, its offspring
  // must also be rejected rather than being saved with a missing parent.
  let changed = true;
  while (changed) {
    changed = false;
    for (const result of checked) {
      if (result.row.issues.length) continue;
      for (const [label, rawCode] of [["dam", result.row.raw.dam_animal_code], ["sire", result.row.raw.sire_animal_code]] as const) {
        const parent = byCode.get(animalCodeKey(rawCode));
        if (parent?.row.issues.length) {
          result.row.issues.push({ category: "invalid", message: `${label}: Parent row “${rawCode}” cannot be imported because it has validation errors.` });
          changed = true;
        }
      }
    }
  }

  return checked.map(({ row, reg, breedId }) => ({
    rowNumber: row.rowNumber,
    raw: row.raw,
    issues: row.issues,
    ...(reg && breedId !== null || reg && !row.breedCandidate ? {
      input: {
        rowNumber: row.rowNumber,
        raw: row.raw,
        animalCode: reg.animalCode,
        name: reg.name,
        sex: reg.sex,
        breedId,
        dateOfBirth: reg.dateOfBirth,
        dateAcquired: reg.dateAcquired,
        source: reg.source,
        status: (enumToken(row.raw.status || "ACTIVE") as AnimalStatus),
        color: reg.color,
        notes: reg.notes,
        identifierType: reg.identifierType,
        identifierValue: reg.identifierValue,
        damAnimalCode: row.raw.dam_animal_code || undefined,
        sireAnimalCode: row.raw.sire_animal_code || undefined,
      },
    } : {}),
  }));
}

export function issueData(issues: RowIssue[]): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  return issues.length ? issues.map((issue) => ({ category: issue.category, message: issue.message })) : Prisma.JsonNull;
}

