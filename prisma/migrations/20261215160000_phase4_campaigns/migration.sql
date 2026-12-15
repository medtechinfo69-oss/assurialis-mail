-- Phase 4: campaign snapshots, idempotent work queue, recipient deliveries and tracking.
CREATE TYPE "CampaignDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED', 'BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED', 'CANCELLED');
CREATE TYPE "CampaignEventType" AS ENUM ('SENT', 'DELIVERED', 'OPEN', 'CLICK', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED', 'FAILED');
CREATE TYPE "CampaignJobKind" AS ENUM ('PREPARE', 'SEND');
CREATE TYPE "CampaignJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "CampaignRatePeriod" AS ENUM ('HOUR', 'DAY');

ALTER TABLE "campaigns"
  ADD COLUMN "content" JSONB,
  ADD COLUMN "templateId" VARCHAR(128),
  ADD COLUMN "templateName" VARCHAR(120),
  ADD COLUMN "audience" JSONB,
  ADD COLUMN "senderId" TEXT,
  ADD COLUMN "scheduledAt" TIMESTAMP(3),
  ADD COLUMN "snapshotAt" TIMESTAMP(3),
  ADD COLUMN "startedAt" TIMESTAMP(3),
  ADD COLUMN "completedAt" TIMESTAMP(3),
  ADD COLUMN "totalRecipients" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "sentCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "failedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "skippedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "queueSequence" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastError" TEXT;

CREATE INDEX "campaigns_status_scheduledAt_idx" ON "campaigns"("status", "scheduledAt");
CREATE INDEX "campaigns_updatedAt_idx" ON "campaigns"("updatedAt");
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_senderId_fkey"
  FOREIGN KEY ("senderId") REFERENCES "sender_identities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "campaign_deliveries" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "status" "CampaignDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lockedAt" TIMESTAMP(3),
  "messageId" VARCHAR(512),
  "unsubscribeTokenHash" VARCHAR(64) NOT NULL,
  "trackingTokenHash" VARCHAR(64) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "firstOpenedAt" TIMESTAMP(3),
  "lastOpenedAt" TIMESTAMP(3),
  "openCount" INTEGER NOT NULL DEFAULT 0,
  "firstClickedAt" TIMESTAMP(3),
  "lastClickedAt" TIMESTAMP(3),
  "clickCount" INTEGER NOT NULL DEFAULT 0,
  "failureMessage" VARCHAR(500),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "campaign_deliveries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "campaign_deliveries_messageId_key" ON "campaign_deliveries"("messageId");
CREATE UNIQUE INDEX "campaign_deliveries_unsubscribeTokenHash_key" ON "campaign_deliveries"("unsubscribeTokenHash");
CREATE UNIQUE INDEX "campaign_deliveries_trackingTokenHash_key" ON "campaign_deliveries"("trackingTokenHash");
CREATE UNIQUE INDEX "campaign_deliveries_campaignId_contactId_key" ON "campaign_deliveries"("campaignId", "contactId");
CREATE INDEX "campaign_deliveries_campaignId_status_createdAt_idx" ON "campaign_deliveries"("campaignId", "status", "createdAt");
CREATE INDEX "campaign_deliveries_status_lockedAt_idx" ON "campaign_deliveries"("status", "lockedAt");
ALTER TABLE "campaign_deliveries" ADD CONSTRAINT "campaign_deliveries_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campaign_deliveries" ADD CONSTRAINT "campaign_deliveries_contactId_fkey"
  FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "campaign_jobs" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "sequence" INTEGER NOT NULL,
  "kind" "CampaignJobKind" NOT NULL,
  "status" "CampaignJobStatus" NOT NULL DEFAULT 'PENDING',
  "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "cursorId" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "dispatchAttempt" INTEGER NOT NULL DEFAULT 0,
  "dispatchedAt" TIMESTAMP(3),
  "qstashMessageId" VARCHAR(160),
  "lockedAt" TIMESTAMP(3),
  "lastError" VARCHAR(500),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "campaign_jobs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "campaign_jobs_campaignId_sequence_key" ON "campaign_jobs"("campaignId", "sequence");
CREATE INDEX "campaign_jobs_status_runAt_dispatchedAt_idx" ON "campaign_jobs"("status", "runAt", "dispatchedAt");
CREATE INDEX "campaign_jobs_campaignId_status_idx" ON "campaign_jobs"("campaignId", "status");
ALTER TABLE "campaign_jobs" ADD CONSTRAINT "campaign_jobs_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "campaign_events" (
  "id" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "type" "CampaignEventType" NOT NULL,
  "source" VARCHAR(40) NOT NULL DEFAULT 'internal',
  "externalId" VARCHAR(255),
  "url" VARCHAR(2048),
  "metadata" JSONB,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "campaign_events_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "campaign_events_source_externalId_key" ON "campaign_events"("source", "externalId");
CREATE INDEX "campaign_events_campaignId_type_occurredAt_idx" ON "campaign_events"("campaignId", "type", "occurredAt");
CREATE INDEX "campaign_events_deliveryId_type_occurredAt_idx" ON "campaign_events"("deliveryId", "type", "occurredAt");
ALTER TABLE "campaign_events" ADD CONSTRAINT "campaign_events_campaignId_fkey"
  FOREIGN KEY ("campaignId") REFERENCES "campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "campaign_events" ADD CONSTRAINT "campaign_events_deliveryId_fkey"
  FOREIGN KEY ("deliveryId") REFERENCES "campaign_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "campaign_send_buckets" (
  "id" TEXT NOT NULL,
  "period" "CampaignRatePeriod" NOT NULL,
  "bucketStart" TIMESTAMP(3) NOT NULL,
  "reserved" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "campaign_send_buckets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "campaign_send_buckets_period_bucketStart_key" ON "campaign_send_buckets"("period", "bucketStart");
CREATE INDEX "campaign_send_buckets_bucketStart_idx" ON "campaign_send_buckets"("bucketStart");

-- Keep all server-side campaign data inaccessible to Supabase's public API roles.
ALTER TABLE "campaign_deliveries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "campaign_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "campaign_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "campaign_send_buckets" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "campaign_deliveries", "campaign_jobs", "campaign_events", "campaign_send_buckets" FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
