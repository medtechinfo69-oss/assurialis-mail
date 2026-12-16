-- Remove optional VPN/Proxy routing table and per-account column cleanly (idempotent)
ALTER TABLE "public"."smtp_accounts" DROP COLUMN IF EXISTS "vpnMode";
DROP TABLE IF EXISTS "public"."vpn_proxy_configs";
