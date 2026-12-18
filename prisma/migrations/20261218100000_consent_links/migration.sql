ALTER TABLE "campaign_deliveries" ADD COLUMN "consentTokenHash" VARCHAR(64);
CREATE UNIQUE INDEX "campaign_deliveries_consentTokenHash_key" ON "campaign_deliveries"("consentTokenHash");
