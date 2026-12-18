import { animalImportColumns } from "@/backend/animals/bulk-import";

const headers = animalImportColumns.map((column) => column.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()));
const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`;

export function GET() {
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
