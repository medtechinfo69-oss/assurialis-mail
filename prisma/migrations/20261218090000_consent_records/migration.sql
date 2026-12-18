CREATE TABLE "consent_records" (
  "id" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "noticeAcknowledged" BOOLEAN NOT NULL DEFAULT false,
  "partnerOptIn" BOOLEAN NOT NULL DEFAULT false,
  "termsVersion" VARCHAR(80) NOT NULL,
  "ipAddress" VARCHAR(64),
  "userAgent" VARCHAR(512),
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "consent_records_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "consent_records_contactId_recordedAt_idx" ON "consent_records"("contactId", "recordedAt");
