-- Authentication is not implemented yet. Import batches remain farm-scoped,
-- while their user attribution is nullable until a signed-in user is available.
ALTER TABLE "import_batches" ALTER COLUMN "uploadedByUserId" DROP NOT NULL;
