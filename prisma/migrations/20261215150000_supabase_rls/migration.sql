-- Supabase exposes the public schema through PostgREST. The app accesses data
-- only through its server-side Prisma connection, so public client roles get no
-- table privileges and every current table is protected by row-level security.
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "uploaded_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contacts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact_tags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "saved_segments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact_lists" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "contact_list_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "import_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "import_chunks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "import_issues" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "campaigns" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "activity_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sending_domains" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sender_identities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "deliverability_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
