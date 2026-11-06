-- Before deploying this migration to a project where the initial migration was
-- applied as postgres, run data/supabase/bootstrap.sql as an administrator.
-- It transfers ownership of Today Menu objects to today_menu_migrator.

CREATE TYPE "guest_token_hash_algorithm" AS ENUM (
  'SHA256'
);

CREATE TYPE "idempotency_scope_type" AS ENUM (
  'ACTOR',
  'ANONYMOUS'
);

CREATE TYPE "idempotency_status" AS ENUM (
  'IN_PROGRESS',
  'COMPLETED'
);

CREATE TABLE "guest_access_tokens" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "actor_id" UUID NOT NULL,
  "token_hash" CHAR(64) NOT NULL,
  "hash_algorithm" "guest_token_hash_algorithm" NOT NULL DEFAULT 'SHA256',
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "last_used_at" TIMESTAMPTZ(3),
  "revoked_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "guest_access_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guest_access_tokens_token_hash_check"
    CHECK (btrim("token_hash") ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "guest_access_tokens_expires_check"
    CHECK ("expires_at" > "created_at"),
  CONSTRAINT "guest_access_tokens_last_used_check"
    CHECK ("last_used_at" IS NULL OR "last_used_at" >= "created_at"),
  CONSTRAINT "guest_access_tokens_revoked_check"
    CHECK ("revoked_at" IS NULL OR "revoked_at" >= "created_at")
);

CREATE UNIQUE INDEX "guest_access_tokens_token_hash_key"
  ON "guest_access_tokens" ("token_hash");

CREATE INDEX "guest_access_tokens_actor_expires_idx"
  ON "guest_access_tokens" ("actor_id", "expires_at");

CREATE INDEX "guest_access_tokens_expires_idx"
  ON "guest_access_tokens" ("expires_at");

CREATE TABLE "idempotency_records" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "actor_id" UUID,
  "scope_type" "idempotency_scope_type" NOT NULL,
  "scope_hash" CHAR(64) NOT NULL,
  "idempotency_key_hash" CHAR(64) NOT NULL,
  "http_method" VARCHAR(10) NOT NULL,
  "request_path" VARCHAR(500) NOT NULL,
  "request_hash" CHAR(64) NOT NULL,
  "status" "idempotency_status" NOT NULL DEFAULT 'IN_PROGRESS',
  "response_status" SMALLINT,
  "response_body" JSONB,
  "response_headers" JSONB,
  "lease_token" UUID,
  "locked_until" TIMESTAMPTZ(3),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "completed_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "idempotency_records_actor_scope_check"
    CHECK (
      ("scope_type" = 'ACTOR' AND "actor_id" IS NOT NULL)
      OR ("scope_type" = 'ANONYMOUS' AND "actor_id" IS NULL)
    ),
  CONSTRAINT "idempotency_records_scope_hash_check"
    CHECK (btrim("scope_hash") ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "idempotency_records_key_hash_check"
    CHECK (btrim("idempotency_key_hash") ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "idempotency_records_request_hash_check"
    CHECK (btrim("request_hash") ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "idempotency_records_http_method_check"
    CHECK ("http_method" ~ '^[A-Z]+$'),
  CONSTRAINT "idempotency_records_request_path_check"
    CHECK (left("request_path", 1) = '/'),
  CONSTRAINT "idempotency_records_response_status_check"
    CHECK (
      "response_status" IS NULL
      OR ("response_status" >= 100 AND "response_status" <= 599)
    ),
  CONSTRAINT "idempotency_records_response_headers_check"
    CHECK (
      "response_headers" IS NULL
      OR jsonb_typeof("response_headers") = 'object'
    ),
  CONSTRAINT "idempotency_records_state_check"
    CHECK (
      (
        "status" = 'IN_PROGRESS'
        AND "response_status" IS NULL
        AND "response_body" IS NULL
        AND "response_headers" IS NULL
        AND "completed_at" IS NULL
        AND "lease_token" IS NOT NULL
        AND "locked_until" IS NOT NULL
      )
      OR (
        "status" = 'COMPLETED'
        AND "response_status" IS NOT NULL
        AND "completed_at" IS NOT NULL
        AND "lease_token" IS NULL
        AND "locked_until" IS NULL
      )
    ),
  CONSTRAINT "idempotency_records_expires_check"
    CHECK ("expires_at" > "created_at"),
  CONSTRAINT "idempotency_records_locked_until_check"
    CHECK (
      "locked_until" IS NULL
      OR (
        "locked_until" >= "created_at"
        AND "locked_until" <= "expires_at"
      )
    ),
  CONSTRAINT "idempotency_records_completed_at_check"
    CHECK (
      "completed_at" IS NULL
      OR (
        "completed_at" >= "created_at"
        AND "completed_at" <= "expires_at"
      )
    )
);

CREATE UNIQUE INDEX "idempotency_records_lease_token_key"
  ON "idempotency_records" ("lease_token");

CREATE UNIQUE INDEX "idempotency_records_scope_method_path_key"
  ON "idempotency_records" (
    "scope_type",
    "scope_hash",
    "http_method",
    "request_path",
    "idempotency_key_hash"
  );

CREATE INDEX "idempotency_records_actor_expires_idx"
  ON "idempotency_records" ("actor_id", "expires_at");

CREATE INDEX "idempotency_records_status_locked_idx"
  ON "idempotency_records" ("status", "locked_until");

CREATE INDEX "idempotency_records_expires_idx"
  ON "idempotency_records" ("expires_at");

ALTER TABLE "guest_access_tokens"
  ADD CONSTRAINT "guest_access_tokens_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "actors"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "idempotency_records"
  ADD CONSTRAINT "idempotency_records_actor_id_fkey"
  FOREIGN KEY ("actor_id") REFERENCES "actors"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "actors"
  ADD CONSTRAINT "actors_auth_provider_format_check"
  CHECK (
    "auth_provider" IS NULL
    OR "auth_provider" ~ '^[A-Z][A-Z0-9_]*$'
  );

ALTER TABLE "uploaded_files"
  ADD CONSTRAINT "uploaded_files_storage_provider_check"
  CHECK ("storage_provider" ~ '^[A-Z][A-Z0-9_]*$'),
  ADD CONSTRAINT "uploaded_files_bucket_check"
  CHECK (length(btrim("bucket")) > 0),
  ADD CONSTRAINT "uploaded_files_object_key_check"
  CHECK (
    length(btrim("object_key")) > 0
    AND left("object_key", 1) <> '/'
    AND right("object_key", 1) <> '/'
  ),
  ADD CONSTRAINT "uploaded_files_content_type_check"
  CHECK (length(btrim("content_type")) > 0);

REVOKE ALL PRIVILEGES ON TABLE
  "actors",
  "guest_access_tokens",
  "idempotency_records",
  "recommendation_sessions",
  "session_answers",
  "foods",
  "food_attributes",
  "recommendation_results",
  "recommendation_feedback",
  "meal_logs",
  "meal_log_photos",
  "uploaded_files"
FROM PUBLIC;

DO $$
DECLARE
  data_api_role TEXT;
BEGIN
  FOREACH data_api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role']
  LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_roles
      WHERE rolname = data_api_role
    ) THEN
      EXECUTE format(
        'REVOKE ALL PRIVILEGES ON TABLE
          "actors",
          "guest_access_tokens",
          "idempotency_records",
          "recommendation_sessions",
          "session_answers",
          "foods",
          "food_attributes",
          "recommendation_results",
          "recommendation_feedback",
          "meal_logs",
          "meal_log_photos",
          "uploaded_files"
        FROM %I',
        data_api_role
      );
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname = 'today_menu_runtime'
  ) THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      "actors",
      "guest_access_tokens",
      "idempotency_records",
      "recommendation_sessions",
      "session_answers",
      "foods",
      "food_attributes",
      "recommendation_results",
      "recommendation_feedback",
      "meal_logs",
      "meal_log_photos",
      "uploaded_files"
    TO "today_menu_runtime";
  END IF;
END
$$;
