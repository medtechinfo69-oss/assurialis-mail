-- Multi-sender SMTP accounts (passwords encrypted at rest with AES-256-GCM via AUTH_SECRET).
CREATE TABLE "smtp_accounts" (
  "id" TEXT NOT NULL,
  "label" VARCHAR(100) NOT NULL,
  "providerPreset" VARCHAR(32) NOT NULL DEFAULT 'custom',
  "host" VARCHAR(255) NOT NULL,
  "port" INTEGER NOT NULL DEFAULT 465,
  "username" VARCHAR(320) NOT NULL,
  "encryptedPassword" TEXT NOT NULL,
  "fromEmail" VARCHAR(320) NOT NULL,
  "fromName" VARCHAR(120) NOT NULL,
  "replyTo" VARCHAR(320),
  "dailyLimit" INTEGER NOT NULL DEFAULT 400,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "isEnabled" BOOLEAN NOT NULL DEFAULT true,
  "lastTestedAt" TIMESTAMP(3),
  "lastTestError" VARCHAR(400),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "smtp_accounts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "smtp_accounts_fromEmail_key" ON "smtp_accounts"("fromEmail");
CREATE INDEX "smtp_accounts_isEnabled_isDefault_idx" ON "smtp_accounts"("isEnabled", "isDefault");

ALTER TABLE "campaigns"
  ADD COLUMN "smtpAccountId" TEXT;

CREATE INDEX "campaigns_smtpAccountId_idx" ON "campaigns"("smtpAccountId");
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_smtpAccountId_fkey"
  FOREIGN KEY ("smtpAccountId") REFERENCES "smtp_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Protect encrypted SMTP credentials from Supabase public API roles.
ALTER TABLE "smtp_accounts" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "smtp_accounts" FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
