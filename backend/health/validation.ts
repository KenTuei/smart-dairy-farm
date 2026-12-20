import { z } from "zod";

export const healthEpisodeStatuses = ["OPEN", "MONITORING", "RECOVERED", "CLOSED"] as const;
export const healthSeverities = ["MILD", "MODERATE", "SEVERE", "CRITICAL"] as const;
export const preventiveCareTypes = ["VACCINATION", "DEWORMING", "TICK_CONTROL", "PARASITE_CONTROL", "OTHER"] as const;
export const healthFollowUpOutcomes = ["IMPROVING", "NO_CHANGE", "WORSENED", "RECOVERED", "OTHER"] as const;

const optionalText = (max: number) => z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().max(max).optional(),
);
const optionalDose = z.preprocess(
  (value) => value === "" ? undefined : value,
  z.string().trim().max(120).optional().refine((value) => value === undefined || !/(^|\s)-\s*\d/.test(value), "Dose cannot be negative."),
);
const requiredText = (max: number) => z.string().trim().min(1, "Enter a value.").max(max);
const timestamp = z.iso.datetime({ offset: true });
const date = z.iso.date("Enter a valid calendar date.");
const optionalUuid = z.preprocess((value) => value === "" ? undefined : value, z.uuid().optional());

export const healthListOptionsSchema = z.object({
  animalId: optionalUuid,
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
}).strict();

export const healthTimelineSelectionSchema = z.object({
  animalId: z.uuid(),
  page: z.coerce.number().int().min(1).max(10).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
}).strict();

export type HealthListOptions = z.input<typeof healthListOptionsSchema>;

export const animalHealthEpisodeSchema = z.object({
  animalId: z.uuid(),
  observedAt: timestamp,
  severity: z.enum(healthSeverities).optional(),
  symptoms: requiredText(4000),
  observations: optionalText(4000),
  status: z.enum(healthEpisodeStatuses).optional(),
}).strict();

export const veterinaryVisitSchema = z.object({
  animalId: z.uuid(),
  healthEpisodeId: optionalUuid,
  visitedAt: timestamp,
  providerName: optionalText(200),
  clinicName: optionalText(200),
  providerContact: optionalText(200),
  findings: requiredText(6000),
  diagnosis: optionalText(4000),
  recommendations: optionalText(6000),
}).strict();

export const healthTreatmentSchema = z.object({
  animalId: z.uuid(),
  healthEpisodeId: optionalUuid,
  treatmentName: requiredText(200),
  medicationName: optionalText(200),
  dosage: optionalDose,
  route: optionalText(100),
  frequency: optionalText(160),
  startDate: date,
  endDate: z.preprocess((value) => value === "" ? undefined : value, date.optional()),
  instructions: optionalText(4000),
}).strict().superRefine((value, context) => {
  if (value.endDate && value.endDate < value.startDate) {
    context.addIssue({ code: "custom", path: ["endDate"], message: "Treatment end date cannot be before its start date." });
  }
  if (!value.medicationName && (value.dosage || value.route || value.frequency)) {
    context.addIssue({ code: "custom", path: ["medicationName"], message: "Enter a medication name when dosage, route or frequency is provided." });
  }
});

export const treatmentAdministrationSchema = z.object({
  animalId: z.uuid(),
  treatmentId: z.uuid(),
  administeredAt: timestamp,
  dose: optionalDose,
  notes: optionalText(2000),
}).strict();

export const preventiveCareRecordSchema = z.object({
  animalId: z.uuid(),
  careType: z.enum(preventiveCareTypes),
  productName: optionalText(200),
  productBatch: optionalText(120),
  administeredAt: timestamp,
  nextDueAt: z.preprocess((value) => value === "" ? undefined : value, timestamp.optional()),
  notes: optionalText(3000),
}).strict().superRefine((value, context) => {
  if (value.nextDueAt && Date.parse(value.nextDueAt) < Date.parse(value.administeredAt)) {
    context.addIssue({ code: "custom", path: ["nextDueAt"], message: "The next due date cannot be before the administration date." });
  }
});

export const healthFollowUpSchema = z.object({
  animalId: z.uuid(),
  healthEpisodeId: z.uuid(),
  scheduledAt: timestamp,
  completedAt: z.preprocess((value) => value === "" ? undefined : value, timestamp.optional()),
  observations: optionalText(4000),
  outcome: z.preprocess((value) => value === "" ? undefined : value, z.enum(healthFollowUpOutcomes).optional()),
}).strict().superRefine((value, context) => {
  if (value.outcome && !value.completedAt) {
    context.addIssue({ code: "custom", path: ["completedAt"], message: "A follow-up outcome requires a completion timestamp." });
  }
});
