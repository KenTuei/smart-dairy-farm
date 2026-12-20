import { z } from "zod";

export const milkSessionValues = ["MORNING", "EVENING"] as const;

export const milkProductionDateSchema = z.iso.date("Enter a valid production date.");
export const milkReportPeriodSchema = z.enum(["WEEK", "MONTH"], "Choose a weekly or monthly report.");
export const milkReportSelectionSchema = z.object({
  period: milkReportPeriodSchema,
  referenceDate: milkProductionDateSchema,
});

export type MilkReportPeriod = z.infer<typeof milkReportPeriodSchema>;

/** Computes inclusive calendar boundaries from an Africa/Nairobi date-only value. */
export function getMilkReportDateRange(period: MilkReportPeriod, referenceDate: string): { startDate: string; endDate: string } {
  const parsed = milkProductionDateSchema.parse(referenceDate);
  const anchor = new Date(`${parsed}T00:00:00.000Z`);
  if (period === "MONTH") {
    const start = new Date(anchor);
    start.setUTCDate(1);
    const end = new Date(start);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
  }

  const start = new Date(anchor);
  const daysSinceMonday = (start.getUTCDay() + 6) % 7;
  start.setUTCDate(start.getUTCDate() - daysSinceMonday);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) };
}

const milkQuantitySchema = z
  .union([z.string(), z.number().finite()])
  .transform((value) => String(value).trim())
  .refine((value) => value.length <= 7 && /^\d+(?:\.\d{1,2})?$/.test(value), {
    message: "Enter a nonnegative quantity with no more than two decimal places.",
  })
  .refine((value) => Number(value) <= 9999.99, {
    message: "Quantity cannot exceed 9,999.99 litres.",
  });

export const milkProductionEntrySchema = z.object({
  animalId: z.uuid("Choose a valid animal."),
  productionDate: milkProductionDateSchema,
  session: z.enum(milkSessionValues, "Choose morning or evening milking."),
  quantityLitres: milkQuantitySchema,
});

export type MilkProductionEntryInput = z.infer<typeof milkProductionEntrySchema>;

/** Returns the current calendar date at the farm's configured Africa/Nairobi timezone. */
export function getNairobiProductionDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") => parts.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) throw new Error("Could not determine the Africa/Nairobi calendar date.");
  return `${year}-${month}-${day}`;
}

/** Prisma maps PostgreSQL DATE through DateTime; UTC midnight preserves the supplied calendar date. */
export function toPrismaProductionDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}
