CREATE TABLE "login_attempt_buckets" (
    "key_hash" CHAR(64) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "window_started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blocked_until" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "login_attempt_buckets_pkey" PRIMARY KEY ("key_hash")
);

CREATE INDEX "login_attempt_buckets_updated_at_idx"
ON "login_attempt_buckets"("updated_at");
