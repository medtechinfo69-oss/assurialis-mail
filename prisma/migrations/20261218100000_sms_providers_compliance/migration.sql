-- Reconcile additively with deployments where the consent/SMS tables were provisioned
-- independently before this Prisma migration. Never drop or rename existing data.
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "phone" VARCHAR(20);
ALTER TABLE "contacts" ADD COLUMN IF NOT EXISTS "consentTextVersion" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "contacts_phone_key" ON "contacts"("phone");
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "hourlyLimit" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "warmupEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "warmupStartedAt" TIMESTAMP(3);
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "errorStreak" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "pausedAt" TIMESTAMP(3);
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "sentCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "smtp_accounts" ADD COLUMN IF NOT EXISTS "bouncedCount" INTEGER NOT NULL DEFAULT 0;

DO $$ BEGIN CREATE TYPE "SmsCampaignStatus" AS ENUM ('DRAFT','SCHEDULED','SENDING','PAUSED','COMPLETED','FAILED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SmsDeliveryStatus" AS ENUM ('QUEUED','PROCESSING','SENT','DELIVERED','FAILED','UNDELIVERED','SUPPRESSED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "SuppressionChannel" AS ENUM ('EMAIL','SMS'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "sms_campaigns" (
  "id" TEXT PRIMARY KEY,
  "name" VARCHAR(160) NOT NULL,
  "message" VARCHAR(2000) NOT NULL,
  "senderId" VARCHAR(11) NOT NULL,
  "provider" VARCHAR(40) NOT NULL DEFAULT 'twilio',
  "prepareCursorId" TEXT,
  "prepareDone" BOOLEAN NOT NULL DEFAULT false,
  "listId" TEXT,
  "status" "SmsCampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "scheduledAt" TIMESTAMP(3),
  "totalCount" INTEGER NOT NULL DEFAULT 0,
  "sentCount" INTEGER NOT NULL DEFAULT 0,
  "deliveredCount" INTEGER NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "sms_campaigns_status_scheduledAt_idx" ON "sms_campaigns"("status","scheduledAt");

CREATE TABLE IF NOT EXISTS "sms_messages" (
  "id" TEXT PRIMARY KEY,
  "campaignId" TEXT NOT NULL REFERENCES "sms_campaigns"("id") ON DELETE CASCADE,
  "contactId" TEXT NOT NULL,
  "phoneNumber" VARCHAR(20) NOT NULL,
  "body" VARCHAR(2000) NOT NULL,
  "status" "SmsDeliveryStatus" NOT NULL DEFAULT 'QUEUED',
  "provider" VARCHAR(40) NOT NULL,
  "providerMessageId" VARCHAR(255),
  "segments" INTEGER NOT NULL DEFAULT 1,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "error" VARCHAR(500),
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "sms_messages_campaignId_contactId_key" ON "sms_messages"("campaignId","contactId");
CREATE UNIQUE INDEX IF NOT EXISTS "sms_messages_providerMessageId_key" ON "sms_messages"("providerMessageId");
CREATE INDEX IF NOT EXISTS "sms_messages_campaignId_status_createdAt_idx" ON "sms_messages"("campaignId","status","createdAt");
CREATE INDEX IF NOT EXISTS "sms_messages_phoneNumber_status_idx" ON "sms_messages"("phoneNumber","status");

CREATE TABLE IF NOT EXISTS "suppression_list" (
  "id" TEXT PRIMARY KEY,
  "channel" "SuppressionChannel" NOT NULL,
  "value" VARCHAR(320) NOT NULL,
  "reason" VARCHAR(40) NOT NULL,
  "source" VARCHAR(80) NOT NULL,
  "contactId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "suppression_list_channel_value_key" ON "suppression_list"("channel","value");
CREATE INDEX IF NOT EXISTS "suppression_list_channel_createdAt_idx" ON "suppression_list"("channel","createdAt");

-- Extend the existing provider registry without removing its existing configuration fields.
ALTER TABLE "providers" ADD COLUMN IF NOT EXISTS "tier" VARCHAR(12) NOT NULL DEFAULT 'paid';
ALTER TABLE "providers" ADD COLUMN IF NOT EXISTS "encryptedCredentials" TEXT;
ALTER TABLE "providers" ADD COLUMN IF NOT EXISTS "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "providers" ADD COLUMN IF NOT EXISTS "configured" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "providers" ADD COLUMN IF NOT EXISTS "commercialModel" VARCHAR(20) NOT NULL DEFAULT 'VARIABLE';
CREATE UNIQUE INDEX IF NOT EXISTS "providers_channel_provider_key" ON "providers"("channel","provider");
CREATE INDEX IF NOT EXISTS "providers_channel_isDefault_idx" ON "providers"("channel","isDefault");
