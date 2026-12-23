import { z } from "zod";

const optionalText = (max: number) => z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().max(max).optional(),
);

const timestamp = z.iso.datetime({ offset: true });
const optionalUuid = z.preprocess((value) => value === "" ? undefined : value, z.uuid().optional());
const serviceText = (max: number) => z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().max(max).optional(),
);

export const heatRecordSchema = z.object({
  animalId: z.uuid("Choose a valid animal."),
  observedAt: timestamp,
  observations: z.string().trim().min(1, "Enter the observed heat signs.").max(2000, "Use no more than 2000 characters."),
  notes: optionalText(2000),
}).strict();

export const breedingServiceSchema = z.object({
  animalId: z.uuid("Choose a valid animal."),
  serviceAt: timestamp,
  method: z.enum(["NATURAL_MATING", "AI"]),
  sireIdentityState: z.enum(["KNOWN", "UNKNOWN"]),
  farmBullAnimalId: optionalUuid,
  externalSireId: optionalUuid,
  semenBatch: serviceText(120),
  providerName: serviceText(200),
  technicianName: serviceText(200),
  notes: serviceText(2000),
}).strict().superRefine((value, context) => {
  const knownSourceCount = Number(Boolean(value.farmBullAnimalId)) + Number(Boolean(value.externalSireId));
  if (value.sireIdentityState === "KNOWN" && knownSourceCount !== 1) {
    context.addIssue({ code: "custom", path: ["sireIdentityState"], message: "Choose exactly one known sire source." });
  }
  if (value.sireIdentityState === "UNKNOWN" && knownSourceCount !== 0) {
    context.addIssue({ code: "custom", path: ["sireIdentityState"], message: "An unknown sire cannot have a selected sire source." });
  }
  if (value.method === "AI" && value.farmBullAnimalId) {
    context.addIssue({ code: "custom", path: ["farmBullAnimalId"], message: "AI services must use an external semen sire source." });
  }
});

export type HeatRecordInput = z.infer<typeof heatRecordSchema>;
export type BreedingServiceInput = z.infer<typeof breedingServiceSchema>;

export function getNairobiDateTimeLocal(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  const hour = part("hour");
  const minute = part("minute");
  if (!year || !month || !day || !hour || !minute) throw new Error("Could not determine the Africa/Nairobi local date and time.");
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function getNairobiCalendarDate(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) throw new Error("Could not determine the Africa/Nairobi calendar date.");
  return `${year}-${month}-${day}`;
}

export function timestampIsNotFuture(value: string, now: Date = new Date()): boolean {
  return new Date(value).getTime() <= now.getTime();
}

export function toBreedingDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}
