-- API / Proxy VPN routing configuration with conditional split-tunneling per SMTP account.
-- Tokens and proxy passwords are encrypted at rest with AES-256-GCM (AUTH_SECRET).
ALTER TABLE "smtp_accounts"
  ADD COLUMN IF NOT EXISTS "vpnMode" VARCHAR(16) NOT NULL DEFAULT 'auto';

CREATE TABLE IF NOT EXISTS "vpn_proxy_configs" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "providerPreset" VARCHAR(32) NOT NULL DEFAULT 'custom_socks5',
  "mode" VARCHAR(24) NOT NULL DEFAULT 'api_token',
  "apiEndpoint" VARCHAR(512),
  "encryptedApiToken" TEXT,
  "proxyHost" VARCHAR(255),
  "proxyPort" INTEGER,
  "proxyUsername" VARCHAR(320),
  "encryptedProxyPassword" TEXT,
  "routingPolicy" VARCHAR(24) NOT NULL DEFAULT 'other_only',
  "bypassDomains" TEXT[] NOT NULL DEFAULT ARRAY[
    'gmail.com',
    'googlemail.com',
    'smtp.gmail.com',
    'outlook.com',
    'outlook.fr',
    'hotmail.com',
    'hotmail.fr',
    'live.com',
    'live.fr',
    'smtp-mail.outlook.com',
    'smtp.office365.com',
    'yahoo.com',
    'yahoo.fr',
    'smtp.mail.yahoo.com',
    'icloud.com',
    'me.com'
  ]::TEXT[],
  "lastTestedAt" TIMESTAMP(3),
  "lastExitIp" VARCHAR(64),
  "lastLatencyMs" INTEGER,
  "lastTestError" VARCHAR(400),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vpn_proxy_configs_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "vpn_proxy_configs" ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE "vpn_proxy_configs" FROM anon, authenticated;
