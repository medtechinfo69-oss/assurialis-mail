CREATE TYPE "SmsCampaignStatus" AS ENUM ('DRAFT','SCHEDULED','SENDING','PAUSED','COMPLETED','FAILED');
CREATE TYPE "SmsDeliveryStatus" AS ENUM ('QUEUED','PROCESSING','SENT','DELIVERED','FAILED','UNDELIVERED','SUPPRESSED');
CREATE TYPE "SuppressionChannel" AS ENUM ('EMAIL','SMS');
ALTER TABLE "contacts" ADD COLUMN "phoneNumber" VARCHAR(16);
CREATE INDEX "contacts_phoneNumber_idx" ON "contacts"("phoneNumber");
CREATE TABLE "sms_campaigns" (
 "id" TEXT NOT NULL,"name" VARCHAR(160) NOT NULL,"message" VARCHAR(1500) NOT NULL,"senderId" VARCHAR(16) NOT NULL,"provider" VARCHAR(40) NOT NULL DEFAULT 'twilio',"prepareCursorId" TEXT,"prepareDone" BOOLEAN NOT NULL DEFAULT false,"listId" TEXT,"status" "SmsCampaignStatus" NOT NULL DEFAULT 'DRAFT',"scheduledAt" TIMESTAMP(3),"totalCount" INTEGER NOT NULL DEFAULT 0,"sentCount" INTEGER NOT NULL DEFAULT 0,"deliveredCount" INTEGER NOT NULL DEFAULT 0,"failedCount" INTEGER NOT NULL DEFAULT 0,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "sms_campaigns_pkey" PRIMARY KEY ("id"), CONSTRAINT "sms_campaigns_listId_fkey" FOREIGN KEY ("listId") REFERENCES "contact_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "sms_campaigns_status_scheduledAt_idx" ON "sms_campaigns"("status","scheduledAt");
CREATE TABLE "sms_messages" (
 "id" TEXT NOT NULL,"campaignId" TEXT NOT NULL,"contactId" TEXT NOT NULL,"phoneNumber" VARCHAR(16) NOT NULL,"body" VARCHAR(1600) NOT NULL,"status" "SmsDeliveryStatus" NOT NULL DEFAULT 'QUEUED',"provider" VARCHAR(40) NOT NULL,"providerMessageId" VARCHAR(200),"segments" INTEGER NOT NULL DEFAULT 1,"attempts" INTEGER NOT NULL DEFAULT 0,"nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"error" VARCHAR(500),"sentAt" TIMESTAMP(3),"deliveredAt" TIMESTAMP(3),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "sms_messages_pkey" PRIMARY KEY ("id"),CONSTRAINT "sms_messages_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "sms_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE,CONSTRAINT "sms_messages_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "sms_messages_providerMessageId_key" ON "sms_messages"("providerMessageId");
CREATE INDEX "sms_messages_campaignId_status_createdAt_idx" ON "sms_messages"("campaignId","status","createdAt");
CREATE INDEX "sms_messages_phoneNumber_status_idx" ON "sms_messages"("phoneNumber","status");
CREATE TABLE "suppression_list" (
 "id" TEXT NOT NULL,"channel" "SuppressionChannel" NOT NULL,"value" VARCHAR(320) NOT NULL,"reason" VARCHAR(120) NOT NULL,"source" VARCHAR(80) NOT NULL,"contactId" TEXT,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "suppression_list_pkey" PRIMARY KEY ("id"),CONSTRAINT "suppression_list_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "suppression_list_channel_value_key" ON "suppression_list"("channel","value");
CREATE INDEX "suppression_list_channel_createdAt_idx" ON "suppression_list"("channel","createdAt");
CREATE TABLE "sender_accounts" (
 "id" TEXT NOT NULL,"name" VARCHAR(120) NOT NULL,"host" VARCHAR(253) NOT NULL,"port" INTEGER NOT NULL,"username" VARCHAR(320) NOT NULL,"passwordEncrypted" TEXT NOT NULL,"passwordIv" VARCHAR(32) NOT NULL,"fromName" VARCHAR(120) NOT NULL,"fromEmail" VARCHAR(320) NOT NULL,"domain" VARCHAR(253) NOT NULL,"isActive" BOOLEAN NOT NULL DEFAULT false,"dailyLimit" INTEGER NOT NULL DEFAULT 100,"hourlyLimit" INTEGER NOT NULL DEFAULT 25,"sentCount" INTEGER NOT NULL DEFAULT 0,"bouncedCount" INTEGER NOT NULL DEFAULT 0,"consecutiveErrors" INTEGER NOT NULL DEFAULT 0,"lastError" VARCHAR(500),"warmupStartedAt" TIMESTAMP(3),"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "sender_accounts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sender_accounts_isActive_updatedAt_idx" ON "sender_accounts"("isActive","updatedAt");
CREATE TABLE "providers" (
 "id" TEXT NOT NULL,"channel" VARCHAR(12) NOT NULL,"provider" VARCHAR(40) NOT NULL,"dailyLimit" INTEGER,"monthlyLimit" INTEGER,"costPerMessage" DECIMAL(12,6),"configured" BOOLEAN NOT NULL DEFAULT false,"isDefault" BOOLEAN NOT NULL DEFAULT false,"isFallback" BOOLEAN NOT NULL DEFAULT false,"status" VARCHAR(24) NOT NULL DEFAULT 'NOT_CONFIGURED',"updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "providers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "providers_channel_provider_key" ON "providers"("channel","provider");
CREATE INDEX "providers_channel_isDefault_idx" ON "providers"("channel","isDefault");
CREATE TABLE "send_logs" (
 "id" TEXT NOT NULL,"channel" VARCHAR(12) NOT NULL,"campaignId" VARCHAR(64) NOT NULL,"recipient" VARCHAR(320) NOT NULL,"provider" VARCHAR(40) NOT NULL,"senderAccountId" VARCHAR(64),"status" VARCHAR(24) NOT NULL,"error" VARCHAR(500),"sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "send_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "send_logs_campaignId_sentAt_idx" ON "send_logs"("campaignId","sentAt");
CREATE INDEX "send_logs_recipient_sentAt_idx" ON "send_logs"("recipient","sentAt");
ALTER TABLE "consent_records" ADD COLUMN "smsOptIn" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sender_accounts" ADD COLUMN "usageHourStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "sender_accounts" ADD COLUMN "usageHourSent" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "sender_accounts" ADD COLUMN "usageDayStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "sender_accounts" ADD COLUMN "usageDaySent" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "send_logs" ADD COLUMN "actor" VARCHAR(120) NOT NULL DEFAULT 'system';
ALTER TABLE "providers" ADD COLUMN "commercialModel" VARCHAR(24) NOT NULL DEFAULT 'VARIABLE';
CREATE UNIQUE INDEX "sms_messages_campaignId_contactId_key" ON "sms_messages"("campaignId","contactId");
ALTER TABLE "sms_campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sms_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sender_accounts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "providers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "suppression_list" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "send_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "consent_records" ENABLE ROW LEVEL SECURITY;
