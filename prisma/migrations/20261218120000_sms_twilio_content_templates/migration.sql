ALTER TABLE "sms_campaigns"
  ADD COLUMN IF NOT EXISTS "contentSid" VARCHAR(34),
  ADD COLUMN IF NOT EXISTS "contentVariables" JSONB;
