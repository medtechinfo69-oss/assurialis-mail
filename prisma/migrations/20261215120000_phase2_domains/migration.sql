-- CreateEnum
CREATE TYPE "DomainStatus" AS ENUM ('PENDING', 'VERIFIED', 'FAILED');

-- CreateEnum
CREATE TYPE "SenderStatus" AS ENUM ('PENDING_EMAIL', 'VERIFIED', 'DISABLED');

-- CreateTable
CREATE TABLE "sending_domains" (
    "id" TEXT NOT NULL,
    "domain" VARCHAR(253) NOT NULL,
    "status" "DomainStatus" NOT NULL DEFAULT 'PENDING',
    "dkimTokens" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "manualDkimRecords" JSONB,
    "sesVerificationStatus" VARCHAR(40),
    "sesDkimStatus" VARCHAR(40),
    "verifiedForSending" BOOLEAN NOT NULL DEFAULT false,
    "trackingDomain" VARCHAR(253) NOT NULL,
    "lastDnsResults" JSONB,
    "lastCheckedAt" TIMESTAMP(3),
    "bimiLogoUrl" VARCHAR(1024),
    "bimiVmcUrl" VARCHAR(1024),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sending_domains_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sender_identities" (
    "id" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,
    "displayName" VARCHAR(120) NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "replyTo" VARCHAR(320),
    "status" "SenderStatus" NOT NULL DEFAULT 'PENDING_EMAIL',
    "emailVerifiedAt" TIMESTAMP(3),
    "verificationTokenHash" VARCHAR(64),
    "verificationExpiresAt" TIMESTAMP(3),
    "lastVerificationSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sender_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "deliverability_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "warmupEnabled" BOOLEAN NOT NULL DEFAULT true,
    "warmupStartedAt" TIMESTAMP(3),
    "dailyLimits" INTEGER[] DEFAULT ARRAY[200, 500, 1000, 2000, 4000, 6000, 10000]::INTEGER[],
    "hourlyLimit" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "deliverability_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sending_domains_domain_key" ON "sending_domains"("domain");

-- CreateIndex
CREATE INDEX "sending_domains_status_updatedAt_idx" ON "sending_domains"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "sending_domains_trackingDomain_key" ON "sending_domains"("trackingDomain");

-- CreateIndex
CREATE UNIQUE INDEX "sender_identities_email_key" ON "sender_identities"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sender_identities_verificationTokenHash_key" ON "sender_identities"("verificationTokenHash");

-- CreateIndex
CREATE INDEX "sender_identities_domainId_status_idx" ON "sender_identities"("domainId", "status");

-- AddForeignKey
ALTER TABLE "sender_identities" ADD CONSTRAINT "sender_identities_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "sending_domains"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

