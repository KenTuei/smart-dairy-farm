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

export const pregnancyCheckSchema = z.object({
  animalId: z.uuid("Choose a valid animal."),
  breedingCycleId: z.uuid("Choose a valid breeding cycle."),
  checkedAt: timestamp,
  outcome: z.enum(["PREGNANT", "NOT_PREGNANT", "INCONCLUSIVE"]),
  method: z.preprocess((value) => value === "" ? undefined : value, z.enum(["RECTAL_PALPATION", "ULTRASOUND", "OTHER"]).optional()),
  estimatedFromServiceId: optionalUuid,
  estimatedCalvingDate: z.preprocess((value) => value === "" ? undefined : value, z.iso.date().optional()),
  examinerName: serviceText(200),
  notes: serviceText(2000),
}).strict().superRefine((value, context) => {
  const hasEstimate = Boolean(value.estimatedFromServiceId || value.estimatedCalvingDate);
  if (value.outcome !== "PREGNANT" && hasEstimate) {
    context.addIssue({ code: "custom", path: ["outcome"], message: "Only a pregnant result can include an estimated calving date." });
  }
  if (value.estimatedFromServiceId && value.estimatedCalvingDate) {
    context.addIssue({ code: "custom", path: ["estimatedCalvingDate"], message: "Choose a service-based estimate or a manual date, not both." });
  }
});

const calfBirthSchema = z.object({
  sex: z.preprocess((value) => value === "" ? undefined : value, z.enum(["FEMALE", "MALE"]).optional()),
  outcome: z.enum(["LIVE", "STILLBORN", "DIED_AFTER_BIRTH", "UNKNOWN"]),
  sireServiceId: optionalUuid,
  notes: serviceText(2000),
}).strict();

export const calvingRecordSchema = z.object({
  animalId: z.uuid("Choose a valid animal."),
  breedingCycleId: z.uuid("Choose a valid breeding cycle."),
  calvedAt: timestamp,
  outcome: z.enum(["NORMAL", "ASSISTED", "DYSTOCIA", "ABORTION", "OTHER"]),
  notes: serviceText(2000),
  calves: z.preprocess((value) => {
    if (typeof value !== "string") return value;
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  }, z.array(calfBirthSchema).max(10, "Record no more than 10 calves for one calving.")),
}).strict();

export type HeatRecordInput = z.infer<typeof heatRecordSchema>;
export type BreedingServiceInput = z.infer<typeof breedingServiceSchema>;
export type PregnancyCheckInput = z.infer<typeof pregnancyCheckSchema>;
export type CalvingRecordInput = z.infer<typeof calvingRecordSchema>;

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

export function estimateCalvingDateFromService(serviceAt: Date): Date {
  const estimate = toBreedingDate(getNairobiCalendarDate(serviceAt));
  estimate.setUTCDate(estimate.getUTCDate() + 283);
  return estimate;
}
