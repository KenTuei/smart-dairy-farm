import { z } from "zod";

export const feedingDateSchema = z.iso.date("Enter a valid feeding date.");

const feedingQuantitySchema = z
  .union([z.string(), z.number().finite()])
  .transform((value) => String(value).trim())
  .refine((value) => /^\d{1,9}(?:\.\d{1,3})?$/.test(value), {
    message: "Enter a positive quantity with no more than three decimal places.",
  })
  .refine((value) => Number(value) > 0, {
    message: "Quantity must be greater than zero.",
  });

export const feedingEntrySchema = z.object({
  animalId: z.uuid("Choose a valid animal."),
  feedingDate: feedingDateSchema,
  feedingTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid feeding time."),
  feedName: z.string().trim().min(1, "Enter the feed or ration name.").max(120, "Feed name cannot exceed 120 characters."),
  quantity: feedingQuantitySchema,
  unit: z.string().trim().min(1, "Enter the quantity unit.").max(24, "Unit cannot exceed 24 characters."),
  notes: z.string().trim().max(500, "Notes cannot exceed 500 characters.").transform((value) => value || null),
});

export type FeedingEntryInput = z.infer<typeof feedingEntrySchema>;

export function getNairobiFeedingTime(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Nairobi",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = parts.find((item) => item.type === "hour")?.value;
  const minute = parts.find((item) => item.type === "minute")?.value;
  if (!hour || !minute) throw new Error("Could not determine the Africa/Nairobi feeding time.");
  return `${hour}:${minute}`;
}
