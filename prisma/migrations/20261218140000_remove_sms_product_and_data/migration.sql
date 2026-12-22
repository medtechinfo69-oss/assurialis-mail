-- Permanently remove SMS functionality and erase SMS-specific records.
-- E-mail provider records and e-mail suppression entries are preserved.

DELETE FROM "providers" WHERE lower("channel") = 'sms';
DELETE FROM "activity_logs"
WHERE lower("action") LIKE 'sms.%'
   OR lower("actor") = 'sms-webhook'
   OR "entity" IN ('SmsCampaign', 'SmsMessage');

DROP TABLE IF EXISTS "sms_messages" CASCADE;
DROP TABLE IF EXISTS "sms_campaigns" CASCADE;

-- Keep only e-mail suppression entries; SMS opt-out data is purged with the feature.
DELETE FROM "suppression_list" WHERE "channel"::text = 'SMS';
ALTER TABLE "suppression_list" ALTER COLUMN "channel" TYPE TEXT USING "channel"::text;
DROP TYPE IF EXISTS "SuppressionChannel";
CREATE TYPE "SuppressionChannel" AS ENUM ('EMAIL');
ALTER TABLE "suppression_list" ALTER COLUMN "channel" TYPE "SuppressionChannel" USING "channel"::"SuppressionChannel";

-- Phone numbers and SMS-specific consent labels were stored on contacts.
ALTER TABLE "contacts" DROP COLUMN IF EXISTS "phone";
ALTER TABLE "contacts" DROP COLUMN IF EXISTS "consentTextVersion";

DROP TYPE IF EXISTS "SmsDeliveryStatus";
DROP TYPE IF EXISTS "SmsCampaignStatus";
