-- Encrypted import blob storage backed directly by PostgreSQL (zero external Blob token required).
-- Client uploads AES-256-GCM encrypted slices; server reassembles on import and deletes immediately after.
CREATE TABLE IF NOT EXISTS "import_blob_parts" (
  "id" TEXT NOT NULL,
  "path" VARCHAR(512) NOT NULL,
  "partIndex" INTEGER NOT NULL,
  "ownerId" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "import_blob_parts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "import_blob_parts_path_partIndex_key" ON "import_blob_parts"("path", "partIndex");
CREATE INDEX IF NOT EXISTS "import_blob_parts_path_idx" ON "import_blob_parts"("path");
CREATE INDEX IF NOT EXISTS "import_blob_parts_createdAt_idx" ON "import_blob_parts"("createdAt");

ALTER TABLE "import_blob_parts" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "import_blob_parts" FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
