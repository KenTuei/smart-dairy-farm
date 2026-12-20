import { z } from "zod";

export const animalSexOptions = ["FEMALE", "MALE"] as const;
export const animalSourceOptions = [
  "BORN_ON_FARM",
  "PURCHASED",
  "TRANSFERRED_IN",
  "OTHER",
] as const;
export const animalStatusOptions = [
  "ACTIVE",
  "SOLD",
  "DECEASED",
  "TRANSFERRED",
  "MISSING",
  "CULLED",
] as const;
export const identifierTypeOptions = [
  "EAR_TAG",
  "RFID",
  "TATTOO",
  "BRAND",
  "OTHER",
] as const;

export const standardDairyBreedNames = ["Friesian", "Ayrshire", "Jersey", "Guernsey", "Crossbreed"] as const;

export const breedNameSchema = z.string().trim().min(2, "Breed name must contain at least 2 characters.").max(100, "Breed name must be 100 characters or fewer.");

const optionalText = z.string().trim().max(500).optional();

export const animalRegistrationSchema = z
  .object({
    animalCode: z.string().trim().min(1, "Enter an animal code.").max(50),
    name: optionalText,
    sex: z.enum(animalSexOptions, "Choose the animal's sex."),
    dateOfBirth: z.iso.date().optional(),
    dateAcquired: z.iso.date().optional(),
    source: z.enum(animalSourceOptions),
    breedId: z.uuid().optional(),
    color: optionalText,
    notes: optionalText,
    identifierType: z.enum(identifierTypeOptions).optional(),
    identifierValue: z.string().trim().max(100).optional(),
  })
  .superRefine((values, context) => {
    if (values.dateOfBirth && values.dateAcquired && values.dateAcquired < values.dateOfBirth) {
      context.addIssue({
        code: "custom",
        message: "Acquisition date cannot be earlier than date of birth.",
        path: ["dateAcquired"],
      });
    }

    if (Boolean(values.identifierType) !== Boolean(values.identifierValue)) {
      context.addIssue({
        code: "custom",
        message: "Choose an identifier type and enter its value, or leave both blank.",
        path: [values.identifierType ? "identifierValue" : "identifierType"],
      });
    }
  });

export type AnimalRegistrationInput = z.infer<typeof animalRegistrationSchema>;
