-- Phase 7: automation workflows, RGPD signup forms and submissions.
CREATE TYPE "AutomationTrigger" AS ENUM (
  'CONTACT_CREATED',
  'OPENED_NO_CLICK',
  'ENGAGEMENT_THRESHOLD',
  'RENEWAL_ANNIVERSARY',
  'INACTIVE_DAYS'
);

CREATE TABLE "automation_workflows" (
  "id" TEXT NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "description" VARCHAR(320) NOT NULL DEFAULT '',
  "trigger" "AutomationTrigger" NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "delayHours" INTEGER NOT NULL DEFAULT 0,
  "threshold" INTEGER NOT NULL DEFAULT 70,
  "subject" VARCHAR(255) NOT NULL,
  "bodyText" TEXT NOT NULL,
  "listId" TEXT,
  "totalRuns" INTEGER NOT NULL DEFAULT 0,
  "lastRunAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "automation_workflows_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "automation_workflows_enabled_trigger_idx" ON "automation_workflows"("enabled", "trigger");

CREATE TABLE "signup_forms" (
  "id" TEXT NOT NULL,
  "slug" VARCHAR(80) NOT NULL,
  "title" VARCHAR(140) NOT NULL,
  "description" VARCHAR(400) NOT NULL DEFAULT '',
  "buttonLabel" VARCHAR(60) NOT NULL DEFAULT 'S’inscrire',
  "consentText" VARCHAR(500) NOT NULL,
  "successMessage" VARCHAR(300) NOT NULL DEFAULT 'Merci, votre inscription a bien été enregistrée.',
  "listId" TEXT,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "submissionsCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "signup_forms_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "signup_forms_slug_key" ON "signup_forms"("slug");
CREATE INDEX "signup_forms_enabled_idx" ON "signup_forms"("enabled");

CREATE TABLE "signup_submissions" (
  "id" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "contactId" TEXT,
  "email" VARCHAR(320) NOT NULL,
  "prenom" VARCHAR(120) NOT NULL DEFAULT '',
  "nom" VARCHAR(120) NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "signup_submissions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "signup_submissions_formId_createdAt_idx" ON "signup_submissions"("formId", "createdAt");
ALTER TABLE "signup_submissions" ADD CONSTRAINT "signup_submissions_formId_fkey"
  FOREIGN KEY ("formId") REFERENCES "signup_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Enforce Supabase RLS & zero public grants on all Phase 7 tables.
ALTER TABLE "automation_workflows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "signup_forms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "signup_submissions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "automation_workflows", "signup_forms", "signup_submissions" FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
