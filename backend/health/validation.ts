import { z } from "zod";

export const healthEpisodeStatuses = ["OPEN", "MONITORING", "RECOVERED", "CLOSED"] as const;
export const healthSeverities = ["MILD", "MODERATE", "SEVERE", "CRITICAL"] as const;
export const preventiveCareTypes = ["VACCINATION", "DEWORMING", "TICK_CONTROL", "PARASITE_CONTROL", "OTHER"] as const;
export const preventiveCareRecurrenceUnits = ["DAYS", "WEEKS", "MONTHS", "YEARS"] as const;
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

const recurrenceInterval = z.preprocess((value) => value === "" || value === undefined ? undefined : value,
  z.coerce.number().int().min(1).max(3650).optional());
const optionalRecurrenceUnit = z.preprocess((value) => value === "" ? undefined : value,
  z.enum(preventiveCareRecurrenceUnits).optional());

export const preventiveCarePlanSchema = z.object({
  animalId: z.uuid(),
  careType: z.enum(preventiveCareTypes),
  description: requiredText(200),
  productName: optionalText(200),
  productReference: optionalText(120),
  recurrenceInterval,
  recurrenceUnit: optionalRecurrenceUnit,
  initialDueDate: date,
}).strict().superRefine((value, context) => {
  if ((value.recurrenceInterval === undefined) !== (value.recurrenceUnit === undefined)) {
    context.addIssue({ code: "custom", path: [value.recurrenceInterval === undefined ? "recurrenceInterval" : "recurrenceUnit"], message: "Choose both a recurrence interval and unit, or leave both blank for one-time care." });
  }
  const maxByUnit = { DAYS: 3650, WEEKS: 520, MONTHS: 600, YEARS: 50 } as const;
  if (value.recurrenceInterval !== undefined && value.recurrenceUnit && value.recurrenceInterval > maxByUnit[value.recurrenceUnit]) {
    context.addIssue({ code: "custom", path: ["recurrenceInterval"], message: "The recurrence interval is too large." });
  }
});

export const preventiveCareReminderIdSchema = z.object({ reminderId: z.uuid() }).strict();
export const initializeLegacyPreventiveCareReminderSchema = z.object({ sourceRecordId: z.uuid(), reason: requiredText(1000) }).strict();
const reminderMutationBase = {
  reminderId: z.uuid(),
  expectedUpdatedAt: timestamp,
  reason: requiredText(1000),
};
export const preventiveCareReminderRescheduleSchema = z.object({ ...reminderMutationBase, dueDate: date }).strict();
export const preventiveCareReminderCancelSchema = z.object(reminderMutationBase).strict();
export const preventiveCareReminderSupersedeSchema = z.object({ ...reminderMutationBase, replacementDueDate: date }).strict();
export const preventiveCareReminderCompletionSchema = z.object({
  reminderId: z.uuid(),
  administeredAt: timestamp,
  productName: optionalText(200),
  productBatch: optionalText(120),
  notes: optionalText(3000),
}).strict();
export const preventiveCarePlanStatusSchema = z.object({
  planId: z.uuid(),
  expectedUpdatedAt: timestamp,
  status: z.enum(["ACTIVE", "PAUSED", "DEACTIVATED"]),
  reason: requiredText(1000),
}).strict();
export const preventiveCareOccurrenceSchema = z.object({
  planId: z.uuid(),
  dueDate: date,
  reason: requiredText(1000),
}).strict();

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

const correctionMetadata = {
  correctionReason: requiredText(1000),
  expectedUpdatedAt: timestamp,
};

// Relationship and attribution fields are intentionally omitted. A correction
// may amend the record's facts, but cannot move it to another animal/episode,
// replace its submitter, or change its farm.
export const animalHealthEpisodeCorrectionSchema = animalHealthEpisodeSchema
  .omit({ animalId: true })
  .extend({ status: z.enum(healthEpisodeStatuses), ...correctionMetadata })
  .strict();

export const veterinaryVisitCorrectionSchema = veterinaryVisitSchema
  .omit({ animalId: true, healthEpisodeId: true })
  .extend(correctionMetadata)
  .strict();

export const healthTreatmentCorrectionSchema = z.object({
  treatmentName: requiredText(200),
  medicationName: optionalText(200),
  dosage: optionalDose,
  route: optionalText(100),
  frequency: optionalText(160),
  startDate: date,
  endDate: z.preprocess((value) => value === "" ? undefined : value, date.optional()),
  instructions: optionalText(4000),
  ...correctionMetadata,
}).strict().superRefine((value, context) => {
  if (value.endDate && value.endDate < value.startDate) context.addIssue({ code: "custom", path: ["endDate"], message: "Treatment end date cannot be before its start date." });
  if (!value.medicationName && (value.dosage || value.route || value.frequency)) context.addIssue({ code: "custom", path: ["medicationName"], message: "Enter a medication name when dosage, route or frequency is provided." });
});

export const treatmentAdministrationCorrectionSchema = treatmentAdministrationSchema
  .omit({ animalId: true, treatmentId: true })
  .extend(correctionMetadata)
  .strict();

export const preventiveCareRecordCorrectionSchema = z.object({
  careType: z.enum(preventiveCareTypes),
  productName: optionalText(200),
  productBatch: optionalText(120),
  administeredAt: timestamp,
  nextDueAt: z.preprocess((value) => value === "" ? undefined : value, timestamp.optional()),
  notes: optionalText(3000),
  ...correctionMetadata,
}).strict().superRefine((value, context) => {
  if (value.nextDueAt && Date.parse(value.nextDueAt) < Date.parse(value.administeredAt)) context.addIssue({ code: "custom", path: ["nextDueAt"], message: "The next due date cannot be before the administration date." });
});

export const healthFollowUpCorrectionSchema = z.object({
  scheduledAt: timestamp,
  completedAt: z.preprocess((value) => value === "" ? undefined : value, timestamp.optional()),
  observations: optionalText(4000),
  outcome: z.preprocess((value) => value === "" ? undefined : value, z.enum(healthFollowUpOutcomes).optional()),
  ...correctionMetadata,
}).strict().superRefine((value, context) => {
  if (value.outcome && !value.completedAt) context.addIssue({ code: "custom", path: ["completedAt"], message: "A follow-up outcome requires a completion timestamp." });
});

export const healthRecordTypeSchema = z.enum([
  "AnimalHealthEpisode",
  "VeterinaryVisit",
  "HealthTreatment",
  "TreatmentAdministration",
  "PreventiveCareRecord",
  "HealthFollowUp",
]);

export const healthRecordDeletionSchema = z.object({
  recordId: z.uuid(),
  deletionReason: requiredText(1000),
  expectedUpdatedAt: timestamp,
}).strict();
