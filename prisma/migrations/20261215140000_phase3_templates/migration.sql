-- CreateTable
CREATE TABLE "email_templates" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "description" VARCHAR(280) NOT NULL DEFAULT '',
    "subject" VARCHAR(255) NOT NULL,
    "preheader" VARCHAR(255) NOT NULL DEFAULT '',
    "blocks" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_templates_category_updatedAt_idx" ON "email_templates"("category", "updatedAt");

