ALTER TABLE "automation_workflows"
ADD COLUMN "preheader" VARCHAR(255) NOT NULL DEFAULT '',
ADD COLUMN "content" JSONB NOT NULL DEFAULT '[]'::jsonb;
