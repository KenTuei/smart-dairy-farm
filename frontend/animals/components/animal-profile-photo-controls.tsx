"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useActionState } from "react";
import Image from "next/image";
import type { AnimalPhotoActionState } from "@/backend/animals/photo-actions";

const initialState: AnimalPhotoActionState = { success: false, message: "" };
const inputClass = "mt-1.5 min-h-11 w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-sm text-foreground shadow-sm outline-none focus:border-forest focus:ring-2 focus:ring-sage-light";
type BoundPhotoAction = (previousState: AnimalPhotoActionState, formData: FormData) => Promise<AnimalPhotoActionState>;

export function AnimalProfilePhotoControls({
  uploadAction,
  removeAction,
  hasPrimaryPhoto,
}: {
  uploadAction: BoundPhotoAction;
  removeAction: BoundPhotoAction;
  hasPrimaryPhoto: boolean;
}) {
  const [uploadState, uploadFormAction, uploadPending] = useActionState(uploadAction, initialState);
  const [removeState, removeFormAction, removePending] = useActionState(removeAction, initialState);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  function chooseFile(file: File | null) {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = file ? URL.createObjectURL(file) : null;
    setPreviewUrl(previewRef.current);
    setSelectedFile(file);
  }

  function confirmRemoval(event: FormEvent<HTMLFormElement>) {
    if (!window.confirm("Remove this primary photo? Its database reference will be removed, and the action will be retained in the farm audit log.")) {
      event.preventDefault();
    }
  }

  return (
    <div className="mt-5 grid gap-4 border-t border-border pt-5 md:grid-cols-2">
      <form action={uploadFormAction} className="rounded-xl border border-border bg-white p-4">
        <h3 className="text-sm font-semibold text-forest-dark">{hasPrimaryPhoto ? "Replace primary photo" : "Add primary photo"}</h3>
        <p className="mt-1 text-xs leading-5 text-muted">JPEG, PNG or WebP, up to 5 MiB. The image is sanitized before private storage.</p>
        <label className="mt-3 block text-sm font-medium text-foreground">
          Choose photo
          <input
            className={inputClass}
            type="file"
            name="photo"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            required
            disabled={uploadPending}
            onChange={(event) => chooseFile(event.currentTarget.files?.[0] ?? null)}
            aria-describedby="animal-photo-help"
          />
        </label>
        <span id="animal-photo-help" className="sr-only">JPEG, PNG or WebP, no larger than 5 MiB.</span>
        {uploadState.fieldErrors?.photo?.[0] && <p className="mt-1 text-sm text-red-700">{uploadState.fieldErrors.photo[0]}</p>}
        {previewUrl && <Image src={previewUrl} alt="Preview of selected animal photo" width={640} height={480} unoptimized className="mt-3 max-h-40 w-full rounded-lg bg-surface-muted object-contain" />}
        {uploadState.message && <p role={uploadState.success ? "status" : "alert"} className={`mt-3 text-sm ${uploadState.success ? "text-forest-dark" : "text-red-800"}`}>{uploadState.message}</p>}
        <button type="submit" disabled={uploadPending || !selectedFile} className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-forest px-4 text-sm font-semibold text-white hover:bg-forest-dark disabled:cursor-wait disabled:opacity-60">
          {uploadPending ? "Uploading photo…" : hasPrimaryPhoto ? "Replace photo" : "Upload photo"}
        </button>
      </form>

      {hasPrimaryPhoto ? (
        <form action={removeFormAction} onSubmit={confirmRemoval} className="flex flex-col rounded-xl border border-border bg-white p-4">
          <h3 className="text-sm font-semibold text-forest-dark">Remove primary photo</h3>
          <p className="mt-1 flex-1 text-xs leading-5 text-muted">The photo reference is removed from the profile. The farm audit log retains the removal record; private image cleanup is attempted afterward.</p>
          {removeState.message && <p role={removeState.success ? "status" : "alert"} className={`mt-3 text-sm ${removeState.success ? "text-forest-dark" : "text-red-800"}`}>{removeState.message}</p>}
          <button type="submit" disabled={removePending} className="mt-3 inline-flex min-h-10 items-center justify-center rounded-xl border border-red-200 px-4 text-sm font-semibold text-red-800 hover:bg-red-50 disabled:cursor-wait disabled:opacity-60">
            {removePending ? "Removing photo…" : "Remove photo"}
          </button>
        </form>
      ) : <div className="hidden md:block" aria-hidden="true" />}
    </div>
  );
}
