export type ConfirmationFailureSnapshot =
  | { status: string; importedRows: number; invalidRows: number }
  | null
  | "unavailable";

export type ConfirmationFailureResult = {
  success: boolean;
  message: string;
  importedRows?: number;
  skippedRows?: number;
  requiresNewPreview?: boolean;
};

export function confirmationFailureResult(snapshot: ConfirmationFailureSnapshot): ConfirmationFailureResult {
  if (snapshot === "unavailable") {
    return {
      success: false,
      message: "The import result could not be verified because the database is unavailable. Check import history before retrying or uploading again.",
    };
  }
  if (snapshot?.status === "COMPLETED") {
    return {
      success: true,
      importedRows: snapshot.importedRows,
      skippedRows: snapshot.invalidRows,
      message: "The import completed and was saved. The confirmation response was interrupted; verify the result in import history.",
    };
  }
  if (snapshot?.status === "READY") {
    return {
      success: false,
      message: "No completed result is recorded. This preview remains available; check import history before retrying.",
    };
  }
  if (snapshot?.status === "FAILED" || snapshot?.status === "CANCELLED") {
    return {
      success: false,
      requiresNewPreview: true,
      message: "This import is marked as not completed. Review its history and create a fresh preview before trying again.",
    };
  }
  return {
    success: false,
    message: "The final import result could not be established. Check import history before retrying or uploading again.",
  };
}
