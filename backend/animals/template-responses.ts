import ExcelJS from "exceljs";
import { animalImportColumns } from "@/backend/animals/bulk-import";

const headers = animalImportColumns.map((column) => column.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()));
const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`;

export function createCsvAnimalTemplate() {
  const instructions = [
    "# Smart Dairy Farm animal import template",
    "# Required: Animal Code and Sex. Other columns are optional.",
    "# Sex: FEMALE or MALE. Source: BORN_ON_FARM, PURCHASED, TRANSFERRED_IN, OTHER. Blank source defaults to OTHER.",
    "# Status: ACTIVE, SOLD, DECEASED, TRANSFERRED, MISSING, CULLED. Blank status defaults to ACTIVE.",
    "# Dates: YYYY-MM-DD. Identifier Type and Identifier Value must both be filled or both blank.",
    "# Identifier types: EAR_TAG, RFID, TATTOO, BRAND, OTHER. Breed must be an active breed name on JTUEI FARM.",
    "# Dam and sire codes must exist on this farm or in this file. Dam must be female; sire must be male.",
    "# Fill in one animal per row below the column headers. Maximum 8 MB and 10,000 rows per file; no farm-wide herd limit.",
  ].join("\r\n");
  const body = `\uFEFF${instructions}\r\n${headers.map(csvCell).join(",")}\r\n`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="smart-dairy-animals-template.csv"',
      "Cache-Control": "no-store",
    },
  });
}

export async function createXlsxAnimalTemplate() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Smart Dairy Farm Management System";
  workbook.created = new Date();
  const animals = workbook.addWorksheet("Animals");
  animals.addRow(headers);
  animals.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  animals.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF244E3B" } };
  animals.views = [{ state: "frozen", ySplit: 1 }];
  animals.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  animals.columns = headers.map((title) => ({ header: title, key: title, width: Math.max(16, Math.min(34, title.length + 4)) }));
  const instructions = workbook.addWorksheet("Instructions");
  instructions.columns = [{ width: 25 }, { width: 110 }];
  instructions.addRows([
    ["Smart Dairy animal import", "Instructions"],
    ["Required", "Animal Code and Sex. Other fields are optional."],
    ["Enum values", "Sex: FEMALE or MALE. Source: BORN_ON_FARM, PURCHASED, TRANSFERRED_IN, OTHER. Status: ACTIVE, SOLD, DECEASED, TRANSFERRED, MISSING, CULLED."],
    ["Identifiers", "Use Identifier Type and Identifier Value together, or leave both blank. Types: EAR_TAG, RFID, TATTOO, BRAND, OTHER."],
    ["Dates", "Use YYYY-MM-DD. Excel date cells are also accepted."],
    ["Breed", "Enter the active breed name already configured for JTUEI FARM."],
    ["Parentage", "Dam Animal Code and Sire Animal Code must match an animal in this farm or another valid row in this file. A dam must be female; a sire must be male."],
    ["Add records", "Enter one animal per row below the column headers on the Animals sheet."],
    ["File safety", "Maximum file size: 8 MB. Maximum rows per upload: 10,000. There is no total animal limit for the farm; split large files across multiple imports."],
  ]);
  instructions.getRow(1).font = { bold: true, color: { argb: "FF244E3B" } };
  const data = Buffer.from(await workbook.xlsx.writeBuffer());
  return new Response(data, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="smart-dairy-animals-template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
