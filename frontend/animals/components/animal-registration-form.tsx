"use client";

import { useActionState } from "react";
import Link from "next/link";
import { registerAnimal } from "@/backend/animals/actions";
import type { AnimalRegistrationInput } from "@/backend/animals/animal-registration-schema";
import {
  animalSexOptions,
  animalSourceOptions,
  identifierTypeOptions,
} from "@/backend/animals/animal-registration-schema";
import type { AnimalFormState } from "@/backend/animals/animal-form-state";

const initialState: AnimalFormState = {
  success: false,
  message: "",
  resetKey: 0,
};

const labels: Record<string, string> = {
  FEMALE: "Female",
  MALE: "Male",
  BORN_ON_FARM: "Born on farm",
  PURCHASED: "Purchased",
  TRANSFERRED_IN: "Transferred in",
  OTHER: "Other",
  EAR_TAG: "Ear tag",
  RFID: "RFID",
  TATTOO: "Tattoo",
  BRAND: "Brand",
};

function FieldError({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return <p className="mt-1 text-sm text-red-700">{messages[0]}</p>;
}

const inputClassName =
  "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-sage-light";

export function AnimalRegistrationForm({
  breeds,
  action = registerAnimal,
  initialValues,
  mode = "register",
  cancelHref,
  successHref,
}: {
  breeds: { id: string; name: string; isActive?: boolean }[];
  action?: typeof registerAnimal;
  initialValues?: Partial<AnimalRegistrationInput>;
  mode?: "register" | "edit";
  cancelHref?: string;
  successHref?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <form
      key={state.resetKey}
      action={formAction}
      className="rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-7"
    >
      <div className="mb-5">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage">Herd records</p>
        <h2 className="mt-1 text-xl font-semibold tracking-tight text-forest-dark">
          {mode === "edit" ? "Edit animal record" : "Register an animal"}
        </h2>
        <p className="mt-1 text-sm text-muted">
          {mode === "edit" ? "Update the animal’s information." : "Add one animal to this farm’s records."}
        </p>
      </div>

      {state.message && (
        <div
          role={state.success ? "status" : "alert"}
          className={`mb-5 rounded-xl px-4 py-3 text-sm ${
            state.success ? "bg-sage-light text-forest-dark" : "bg-red-50 text-red-800"
          }`}
        >
          {state.message}
          {state.success && successHref && (
            <Link href={successHref} className="ml-2 font-semibold underline underline-offset-2">
              View profile
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-foreground">
          Animal code <span className="text-red-700">*</span>
          <input name="animalCode" required maxLength={50} defaultValue={initialValues?.animalCode ?? ""} className={inputClassName} placeholder="e.g. HF-001" />
          <FieldError messages={state.fieldErrors?.animalCode} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Name <span className="font-normal text-muted">(optional)</span>
          <input name="name" maxLength={500} defaultValue={initialValues?.name ?? ""} className={inputClassName} placeholder="Animal name" />
          <FieldError messages={state.fieldErrors?.name} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Sex <span className="text-red-700">*</span>
          <select name="sex" required defaultValue={initialValues?.sex ?? ""} className={inputClassName}>
            <option value="" disabled>Select sex</option>
            {animalSexOptions.map((value) => <option key={value} value={value}>{labels[value]}</option>)}
          </select>
          <FieldError messages={state.fieldErrors?.sex} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Breed <span className="font-normal text-muted">(optional)</span>
          <select name="breedId" defaultValue={initialValues?.breedId ?? ""} className={inputClassName}>
            <option value="">Select breed</option>
            {breeds.map((breed) => <option key={breed.id} value={breed.id}>{breed.name}{breed.isActive === false ? " (inactive)" : ""}</option>)}
          </select>
          {breeds.length === 0 && <span className="mt-1 block text-xs font-normal text-muted">No active breeds are configured. <Link href="/breeds" className="font-semibold text-forest hover:underline">Open the breed catalogue.</Link></span>}
          <FieldError messages={state.fieldErrors?.breedId} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Date of birth <span className="font-normal text-muted">(optional)</span>
          <input name="dateOfBirth" type="date" defaultValue={initialValues?.dateOfBirth ?? ""} className={inputClassName} />
          <FieldError messages={state.fieldErrors?.dateOfBirth} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Date acquired <span className="font-normal text-muted">(optional)</span>
          <input name="dateAcquired" type="date" defaultValue={initialValues?.dateAcquired ?? ""} className={inputClassName} />
          <FieldError messages={state.fieldErrors?.dateAcquired} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Source
          <select name="source" defaultValue={initialValues?.source ?? "OTHER"} className={inputClassName}>
            {animalSourceOptions.map((value) => <option key={value} value={value}>{labels[value]}</option>)}
          </select>
          <FieldError messages={state.fieldErrors?.source} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Color <span className="font-normal text-muted">(optional)</span>
          <input name="color" maxLength={500} defaultValue={initialValues?.color ?? ""} className={inputClassName} placeholder="Coat color or markings" />
          <FieldError messages={state.fieldErrors?.color} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Identifier type <span className="font-normal text-muted">(optional)</span>
          <select name="identifierType" defaultValue={initialValues?.identifierType ?? ""} className={inputClassName}>
            <option value="">No identifier</option>
            {identifierTypeOptions.map((value) => <option key={value} value={value}>{labels[value] ?? value}</option>)}
          </select>
          <FieldError messages={state.fieldErrors?.identifierType} />
        </label>
        <label className="text-sm font-medium text-foreground">
          Identifier value <span className="font-normal text-muted">(optional)</span>
          <input name="identifierValue" maxLength={100} defaultValue={initialValues?.identifierValue ?? ""} className={inputClassName} placeholder="Ear tag, RFID, etc." />
          <FieldError messages={state.fieldErrors?.identifierValue} />
        </label>
        <label className="text-sm font-medium text-foreground sm:col-span-2">
          Notes <span className="font-normal text-muted">(optional)</span>
          <textarea name="notes" maxLength={500} rows={3} defaultValue={initialValues?.notes ?? ""} className={`${inputClassName} resize-y`} placeholder="Additional details" />
          <FieldError messages={state.fieldErrors?.notes} />
        </label>
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted">
          <span className="text-red-700">*</span> Required fields.{mode === "register" ? " New animals start as active." : ""}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          {cancelHref && (
            <Link href={cancelHref} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-white px-5 py-2.5 text-sm font-semibold text-foreground hover:bg-surface-muted">
              Cancel
            </Link>
          )}
          <button
            type="submit"
            disabled={pending}
            className="min-h-11 rounded-xl bg-forest px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-forest-dark focus-visible:outline-offset-2 disabled:cursor-wait disabled:opacity-60"
          >
            {pending ? "Saving…" : mode === "edit" ? "Save changes" : "Register animal"}
          </button>
        </div>
      </div>
    </form>
  );
}
