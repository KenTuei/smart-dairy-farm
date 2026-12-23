import { z } from "zod";

const dateOnly = z.iso.date("Enter a valid event date.");
const text = (max: number) => z.string().trim().max(max, `Use no more than ${max} characters.`).optional();
const price = z.string().max(13, "Sale price is too large.").regex(/^\d+(?:\.\d{1,2})?$/, "Enter a nonnegative price with no more than two decimal places.")
  .refine((value) => Number(value) <= 9_999_999_999.99, "Sale price is too large.").optional();
const currency = z.string().regex(/^[A-Z]{3}$/, "Enter a three-letter uppercase ISO currency code.").default("KES");

const common = {
  eventDate: dateOnly,
  notes: text(2000),
};

const eventFieldShapes = {
  SALE: {
    salePrice: price,
    saleCurrency: currency,
    buyerName: text(200),
    saleDestination: text(300),
  },
  DEATH: { deathCause: text(500) },
  TRANSFER_OUT: {
    transferDestination: z.string().trim().min(1, "Enter a destination.").max(300),
    receivingParty: text(200),
    reason: text(1000),
  },
  MISSING: { circumstances: text(1000) },
  CULLING: { reason: z.string().trim().min(1, "Enter a culling reason.").max(1000) },
  MISSING_RECOVERY: { reason: z.string().trim().min(1, "Enter a recovery reason.").max(1000) },
} as const;

function createEventBranch<T extends keyof typeof eventFieldShapes>(eventType: T) {
  return z.object({ animalId: z.uuid("Choose a valid animal."), eventType: z.literal(eventType), ...common, ...eventFieldShapes[eventType] }).strict();
}

function correctionEventBranch<T extends keyof typeof eventFieldShapes>(eventType: T) {
  return z.object({
    eventId: z.uuid("Choose a valid lifecycle event."),
    correctionReason: z.string().trim().min(1, "Enter a correction reason.").max(1000),
    eventType: z.literal(eventType),
    ...common,
    ...eventFieldShapes[eventType],
  }).strict();
}

export const animalLifecycleEventSchema = z.discriminatedUnion("eventType", [
  createEventBranch("SALE"), createEventBranch("DEATH"), createEventBranch("TRANSFER_OUT"),
  createEventBranch("MISSING"), createEventBranch("CULLING"), createEventBranch("MISSING_RECOVERY"),
]);

export const animalLifecycleCorrectionSchema = z.discriminatedUnion("eventType", [
  correctionEventBranch("SALE"), correctionEventBranch("DEATH"), correctionEventBranch("TRANSFER_OUT"),
  correctionEventBranch("MISSING"), correctionEventBranch("CULLING"), correctionEventBranch("MISSING_RECOVERY"),
]);

export type AnimalLifecycleEventInput = z.infer<typeof animalLifecycleEventSchema>;
export type AnimalLifecycleCorrectionInput = z.infer<typeof animalLifecycleCorrectionSchema>;

export function getNairobiCalendarDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") => parts.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) throw new Error("Could not determine the Africa/Nairobi calendar date.");
  return `${year}-${month}-${day}`;
}

export function lifecycleEventDateIsNotFuture(eventDate: string, now: Date = new Date()): boolean {
  return eventDate <= getNairobiCalendarDate(now);
}

export function toLifecycleDate(eventDate: string): Date {
  return new Date(`${eventDate}T00:00:00.000Z`);
}
