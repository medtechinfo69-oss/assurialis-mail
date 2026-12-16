import { z } from 'zod';

export type VpnMode = 'api_token' | 'socks5' | 'http' | 'https';
export type VpnRoutingPolicy = 'other_only' | 'custom_only' | 'all_smtp';
export type AccountVpnMode = 'auto' | 'always' | 'never';

export type VpnPresetKey =
  | 'custom_socks5'
  | 'custom_http'
  | 'custom_api'
  | 'webshare'
  | 'privadovpn'
  | 'mullvad'
  | 'proton'
  | 'windscribe'
  | 'hideme'
  | 'pia'
  | 'nordvpn'
  | 'decodo'
  | 'iproyal';

export type VpnDocCategory = 'free' | 'paid' | 'smtp_ok' | 'api_proxy';

export type VpnProviderPreset = {
  key: VpnPresetKey;
  name: string;
  short: string;
  bg: string;
  color: string;
  badge: string;
  tierType: 'free_and_paid' | 'paid_only' | 'self_hosted';
  defaultMode: VpnMode;
  defaultApiEndpoint?: string;
  defaultHost?: string;
  defaultPort?: number;
  freeQuota: string;
  paidPrice: string;
  protocols: string;
  smtpPortsStatus: 'ok_465_587' | 'blocked_all_smtp' | 'desktop_or_vps_only';
  smtpPortsLabel: string;
  apiTokenLabel: string;
  apiTokenPlaceholder: string;
  serverlessReady: boolean;
  summary: string;
  gmailNote: string;
  setupSteps: string[];
  officialUrl: string;
  categories: VpnDocCategory[];
};

export const DEFAULT_BYPASS_DOMAINS: string[] = [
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
  'me.com',
];

export const TRUSTED_PROVIDER_GROUPS: Array<{
  id: string;
  label: string;
  domains: string[];
}> = [
  { id: 'gmail', label: 'Gmail / Google', domains: ['gmail.com', 'googlemail.com', 'smtp.gmail.com'] },
  {
    id: 'outlook',
    label: 'Outlook / Hotmail / Live',
    domains: ['outlook.com', 'outlook.fr', 'hotmail.com', 'hotmail.fr', 'live.com', 'live.fr', 'smtp-mail.outlook.com', 'smtp.office365.com'],
  },
  { id: 'yahoo', label: 'Yahoo Mail', domains: ['yahoo.com', 'yahoo.fr', 'smtp.mail.yahoo.com'] },
  { id: 'icloud', label: 'iCloud Mail', domains: ['icloud.com', 'me.com'] },
];

export const VPN_PROVIDER_PRESETS: VpnProviderPreset[] = [
  {
    key: 'custom_socks5',
    name: 'VPS / Proxy SOCKS5 dédié',
    short: 'S5',
    bg: '#e5f5f7',
    color: '#0a7984',
    badge: 'SMTP 465/587 OK',
    tierType: 'self_hosted',
    defaultMode: 'socks5',
    defaultPort: 1080,
    freeQuota: 'Logiciels open-source gratuits (Dante / Gost / 3proxy)',
    paidPrice: 'VPS OVH / Hetzner / Contabo ~€4,50–€8,50/mois',
    protocols: 'SOCKS5 (RFC 1928/1929) + auth user/pass',
    smtpPortsStatus: 'ok_465_587',
    smtpPortsLabel: 'Ports 465 / 587 / 2525 ouverts (vous contrôlez le VPS)',
    apiTokenLabel: 'Mot de passe / Token SOCKS5',
    apiTokenPlaceholder: 'Mot de passe de votre utilisateur proxy',
    serverlessReady: true,
    summary:
      'Seule architecture fiable pour router du vrai trafic SMTP (465/587/2525) depuis Vercel serverless vers une IP dédiée différente.',
    gmailNote: 'Gardez Gmail/Outlook en connexion directe (exclus automatiquement) pour éviter les alertes de sécurité Google.',
    setupSteps: [
      'Louez un petit VPS Linux (ex. OVHcloud, Contabo ou Hetzner) avec une IPv4 dédiée.',
      'Installez Dante, Gost ou 3proxy en SOCKS5 sur le port 1080 avec identifiant + mot de passe fort.',
      'Autorisez les ports sortants 465, 587 et 2525 sur le pare-feu du VPS (le port 25 reste optionnel).',
      'Renseignez Hôte, Port, Utilisateur et Mot de passe ici puis cliquez « Vérifier & Activer ».',
    ],
    officialUrl: 'https://github.com/go-gost/gost',
    categories: ['free', 'paid', 'smtp_ok', 'api_proxy'],
  },
  {
    key: 'custom_http',
    name: 'Proxy HTTP / HTTPS CONNECT dédié',
    short: 'HP',
    bg: '#e7f0fc',
    color: '#1b5096',
    badge: 'SMTP 465/587 OK',
    tierType: 'self_hosted',
    defaultMode: 'http',
    defaultPort: 8080,
    freeQuota: 'Squid / Tinyproxy / Gost open-source gratuit',
    paidPrice: 'VPS dédié ~€4,50–€8,50/mois',
    protocols: 'HTTP CONNECT / HTTPS CONNECT + Basic Auth',
    smtpPortsStatus: 'ok_465_587',
    smtpPortsLabel: 'Ports 465 / 587 autorisés selon votre config Squid/Gost',
    apiTokenLabel: 'Mot de passe / Token HTTP Proxy',
    apiTokenPlaceholder: 'Mot de passe Basic Auth du proxy',
    serverlessReady: true,
    summary:
      'Tunnel HTTP CONNECT standard chiffré bout-en-bout par TLS/STARTTLS vers votre serveur SMTP distant.',
    gmailNote: 'Idéal uniquement pour vos autres adresses SMTP personnalisées ; Gmail reste direct.',
    setupSteps: [
      'Déployez Tinyproxy, Squid ou Gost avec la méthode CONNECT autorisée sur les ports 443, 465, 587 et 2525.',
      'Activez l’authentification Basic Auth (identifiant + mot de passe).',
      'Saisissez l’adresse IP ou nom d’hôte public et le port dans ce panneau, puis vérifiez.',
    ],
    officialUrl: 'https://tinyproxy.github.io/',
    categories: ['free', 'paid', 'smtp_ok', 'api_proxy'],
  },
  {
    key: 'custom_api',
    name: 'Passerelle VPN / Proxy par API Token',
    short: 'AP',
    bg: '#edf0ff',
    color: '#3447b2',
    badge: 'API / TOKEN',
    tierType: 'self_hosted',
    defaultMode: 'api_token',
    freeQuota: 'Selon votre passerelle privée / worker',
    paidPrice: 'Variable selon fournisseur ou VPS API',
    protocols: 'REST JSON + Authorization: Bearer <token>',
    smtpPortsStatus: 'ok_465_587',
    smtpPortsLabel: 'Dépend du nœud retourné par votre API',
    apiTokenLabel: 'Clé API / Token Bearer',
    apiTokenPlaceholder: 'votre_token_api_secret',
    serverlessReady: true,
    summary:
      'Connecte n’importe quelle API VPN/Proxy qui accepte un Bearer Token et renvoie en JSON un endpoint SOCKS5/HTTP (host, port, username, password, protocol) ou exitIp.',
    gmailNote: 'L’API est interrogée en direct au clic sur « Vérifier & Activer » puis pour les comptes non exclus.',
    setupSteps: [
      'Entrez l’URL HTTPS de votre endpoint d’état ou d’allocation de proxy.',
      'Collez votre Token API (chiffré en AES-256-GCM dans Supabase).',
      'Format JSON supporté : { host, port, username?, password?, protocol?, exitIp? }.',
    ],
    officialUrl: 'https://github.com/go-gost/gost',
    categories: ['api_proxy', 'smtp_ok'],
  },
  {
    key: 'webshare',
    name: 'Webshare Proxy API',
    short: 'WS',
    bg: '#eaf7f0',
    color: '#12734f',
    badge: '10 GRATUITS · API',
    tierType: 'free_and_paid',
    defaultMode: 'api_token',
    defaultApiEndpoint: 'https://proxy.webshare.io/api/v2/proxy/list/?mode=direct&page=1&page_size=5',
    freeQuota: '10 proxys partagés + 1 Go / mois (permanent, sans CB)',
    paidPrice: 'Datacenter $2,99/m (100 proxys) · Résidentiel $3,50/Go',
    protocols: 'API REST Token + HTTP / SOCKS5 (TCP)',
    smtpPortsStatus: 'blocked_all_smtp',
    smtpPortsLabel: 'Ports SMTP 25, 110, 465 et 587 bloqués (403 anti-spam)',
    apiTokenLabel: 'Clé API Webshare (Token)',
    apiTokenPlaceholder: 'Ex. a1b2c3d4e5f6... (Webshare → API Keys)',
    serverlessReady: true,
    summary:
      'Meilleur plan gratuit permanent pour tester une vraie clé API proxy + rotation d’IP HTTP. Vérification en direct incluse dans Assurialis Mail.',
    gmailNote: 'Attention : Webshare bloque définitivement SMTP (25/465/587). Utilisable pour vérification IP / requêtes HTTP, pas pour envoyer des e-mails SMTP.',
    setupSteps: [
      'Créez un compte gratuit sur webshare.io (10 proxys + 1 Go/mois sans carte).',
      'Allez dans API → Keys et copiez votre Token API.',
      'Collez-le ici : Assurialis appelle l’API Webshare en direct et récupère un proxy actif + son IP de sortie.',
    ],
    officialUrl: 'https://www.webshare.io/',
    categories: ['free', 'paid', 'api_proxy'],
  },
  {
    key: 'privadovpn',
    name: 'PrivadoVPN',
    short: 'PV',
    bg: '#f2ecff',
    color: '#5a32a3',
    badge: '10 GO + SOCKS5',
    tierType: 'free_and_paid',
    defaultMode: 'socks5',
    defaultPort: 1080,
    freeQuota: '10 Go / 30 jours (12 pays, SOCKS5 inclus)',
    paidPrice: 'Promo ~$1,11–$1,48/m (2 ans) · ~$4,99/m mensuel',
    protocols: 'WireGuard, OpenVPN, SOCKS5 (gratuit & payant)',
    smtpPortsStatus: 'desktop_or_vps_only',
    smtpPortsLabel: 'SOCKS5 fourni · vérifier le filtrage 465/587 selon nœud',
    apiTokenLabel: 'Mot de passe SOCKS5 PrivadoVPN',
    apiTokenPlaceholder: 'Mot de passe SOCKS5 généré dans le portail',
    serverlessReady: true,
    summary:
      'Rare VPN suisse offrant encore un vrai accès SOCKS5 dès son offre gratuite (10 Go/mois) et des tarifs payants très agressifs.',
    gmailNote: 'Désactivez-le pour Gmail/Outlook (déjà automatique en mode « Autres e-mails uniquement »).',
    setupSteps: [
      'Créez un compte PrivadoVPN (gratuit 10 Go/mois ou payant).',
      'Dans le tableau de bord client, récupérez l’hôte SOCKS5, le port 1080 et vos identifiants.',
      'Entrez-les en mode Proxy SOCKS5 ci-dessus et cliquez « Vérifier & Activer ».',
    ],
    officialUrl: 'https://privadovpn.com/',
    categories: ['free', 'paid', 'api_proxy'],
  },
  {
    key: 'mullvad',
    name: 'Mullvad VPN',
    short: 'MV',
    bg: '#eef4e8',
    color: '#2c5e2e',
    badge: '€5/M · 465 OK',
    tierType: 'paid_only',
    defaultMode: 'socks5',
    defaultPort: 1080,
    freeQuota: 'Aucun gratuit (test 3h / remboursé 30 jours)',
    paidPrice: '€5 / mois fixe (sans hausse au renouvellement)',
    protocols: 'WireGuard uniquement (OpenVPN retiré jan. 2026) + SOCKS5 interne',
    smtpPortsStatus: 'ok_465_587',
    smtpPortsLabel: 'Port 25 bloqué · Ports 465 (SSL/TLS) et 587 autorisés',
    apiTokenLabel: 'Numéro de compte Mullvad (16 chiffres)',
    apiTokenPlaceholder: 'Uniquement via tunnel WireGuard local/VPS',
    serverlessReady: false,
    summary:
      'Référence vie privée suédoise anonyme (aucun e-mail requis, €5/m fixe). Son SOCKS5 fonctionne uniquement à l’intérieur d’un tunnel WireGuard actif.',
    gmailNote: 'Non connectable directement depuis Vercel serverless sans relais VPS WireGuard ; parfait sur votre PC/VPS + split tunneling.',
    setupSteps: [
      'Créez un numéro de compte anonyme sur mullvad.net (€5/m).',
      'Pour une app web : montez WireGuard Mullvad sur un petit VPS relais, puis exposez un proxy SOCKS5 privé (port 1080).',
      'Renseignez l’adresse publique de votre VPS relais dans le mode « VPS / Proxy SOCKS5 dédié ».',
    ],
    officialUrl: 'https://mullvad.net/',
    categories: ['paid', 'smtp_ok'],
  },
  {
    key: 'proton',
    name: 'Proton VPN',
    short: 'PR',
    bg: '#f4eefe',
    color: '#6d4aff',
    badge: 'GRATUIT ILLIMITÉ',
    tierType: 'free_and_paid',
    defaultMode: 'api_token',
    freeQuota: 'Illimité · Sans pub (10 pays auto, 1 appareil)',
    paidPrice: 'Plus $3,49/m (2 ans) · $4,49/m (1 an) · $9,99/m',
    protocols: 'WireGuard, OpenVPN, Stealth (aucun SOCKS5 natif)',
    smtpPortsStatus: 'desktop_or_vps_only',
    smtpPortsLabel: 'Port 25 bloqué · 465/587 OK via tunnel WireGuard',
    apiTokenLabel: 'Non applicable (pas de SOCKS5/API HTTP public)',
    apiTokenPlaceholder: 'Nécessite un VPS WireGuard + proxy local',
    serverlessReady: false,
    summary:
      'Meilleur VPN gratuit illimité du marché (audits no-logs Securitum 2022–2026). Pas de proxy SOCKS5 autonome — WireGuard/OpenVPN uniquement.',
    gmailNote: 'Sur votre poste ou VPS, activez le Split Tunneling pour exclure Gmail/Outlook et protéger uniquement vos autres outils.',
    setupSteps: [
      'Utilisez le plan gratuit (10 pays auto) ou Plus (140+ pays, 10 appareils, fichiers WireGuard).',
      'Pour l’utiliser depuis Assurialis serverless : chargez la config WireGuard sur un VPS + Gost/Dante SOCKS5.',
    ],
    officialUrl: 'https://protonvpn.com/free-vpn',
    categories: ['free', 'paid'],
  },
  {
    key: 'windscribe',
    name: 'Windscribe',
    short: 'WD',
    bg: '#e8f1fb',
    color: '#1253a4',
    badge: '10 GO · 465/587 OK',
    tierType: 'free_and_paid',
    defaultMode: 'socks5',
    defaultPort: 1080,
    freeQuota: '10 Go / mois (e-mail vérifié, 10 pays dont FR/CH/DE/US)',
    paidPrice: 'Build-a-Plan dès $3/m · Pro $69/an ($9/m)',
    protocols: 'WireGuard, OpenVPN + Proxy Gateway intégré (desktop)',
    smtpPortsStatus: 'ok_465_587',
    smtpPortsLabel: 'Port 25 bloqué · Ports 465 et 587 autorisés',
    apiTokenLabel: 'Mot de passe Proxy Gateway (si exposé via VPS)',
    apiTokenPlaceholder: 'Généré dans Preferences → Proxy Gateway',
    serverlessReady: false,
    summary:
      'Excellent rapport qualité/prix 2026 avec appareils illimités et bloqueur DNS R.O.B.E.R.T. Le SOCKS5 public a été retiré (Proxy Gateway local uniquement).',
    gmailNote: 'Windscribe précise officiellement que Gmail/Outlook bloquent parfois les IP VPN partagées : laissez-les en connexion directe !',
    setupSteps: [
      'Activez 10 Go gratuits/mois (e-mail vérifié) ou Build-a-Plan ($3/m).',
      'Utilisez le Split Tunneling dans l’application, ou Proxy Gateway sur un poste/VPS dédié.',
    ],
    officialUrl: 'https://windscribe.com/',
    categories: ['free', 'paid', 'smtp_ok'],
  },
  {
    key: 'hideme',
    name: 'hide.me VPN',
    short: 'HM',
    bg: '#e9f6f8',
    color: '#0e7080',
    badge: 'ILLIMITÉ GRATUIT',
    tierType: 'free_and_paid',
    defaultMode: 'socks5',
    defaultPort: 1080,
    freeQuota: 'Illimité sans inscription (8 pays, débit limité en pointe)',
    paidPrice: '~$5 / mois (abonnement annuel)',
    protocols: 'WireGuard, OpenVPN, IKEv2, SOCKS5 (sur VPN)',
    smtpPortsStatus: 'desktop_or_vps_only',
    smtpPortsLabel: 'Port 25 bloqué · 465/587 à vérifier selon nœud',
    apiTokenLabel: 'Mot de passe SOCKS5 hide.me',
    apiTokenPlaceholder: 'Identifiants SOCKS5 du tableau de bord',
    serverlessReady: false,
    summary:
      'VPN no-log audité avec un plan gratuit illimité sans pub et sans compte obligatoire. Utile pour tester un tunnel avant de passer au VPS dédié.',
    gmailNote: 'Laissez Gmail/Outlook hors du tunnel VPN pour éviter les vérifications 2FA répétées.',
    setupSteps: [
      'Installez hide.me pour tester gratuitement sur votre poste, ou passez au forfait annuel pour tous les emplacements.',
      'Pour Assurialis en production, préférez un VPS SOCKS5 dédié.',
    ],
    officialUrl: 'https://hide.me/en/free-vpn/',
    categories: ['free', 'paid'],
  },
  {
    key: 'pia',
    name: 'Private Internet Access',
    short: 'PI',
    bg: '#eaf8e7',
    color: '#257c1c',
    badge: 'SOCKS5 · ~$2/M',
    tierType: 'paid_only',
    defaultMode: 'socks5',
    defaultPort: 1080,
    freeQuota: 'Aucun gratuit (remboursé 30 jours)',
    paidPrice: '~$2,03–$2,19/m (2–3 ans) · $11,95/m · IP dédiée +$2,50/m',
    protocols: 'WireGuard, OpenVPN, SOCKS5 (Pays-Bas) + port forwarding',
    smtpPortsStatus: 'desktop_or_vps_only',
    smtpPortsLabel: 'Port 25 bloqué · 465/587 soumis au filtrage anti-abus',
    apiTokenLabel: 'Mot de passe SOCKS5 PIA',
    apiTokenPlaceholder: 'Identifiant/mot de passe SOCKS5 générés dans PIA',
    serverlessReady: true,
    summary:
      'Meilleur VPN payant pas cher avec vrai serveur SOCKS5 inclus (NL), appareils illimités et option IP dédiée ($2,50/m) prouvée no-logs devant tribunal.',
    gmailNote: 'Une IP dédiée PIA réduit nettement les CAPTCHAs — mais Gmail/Outlook restent plus sûrs en connexion directe.',
    setupSteps: [
      'Dans votre compte PIA, ouvrez Downloads → Proxy Setup et générez vos identifiants SOCKS5.',
      'Entrez le serveur NL (proxy-nl.privateinternetaccess.com), port 1080 et vos identifiants ici.',
    ],
    officialUrl: 'https://www.privateinternetaccess.com/',
    categories: ['paid', 'api_proxy'],
  },
  {
    key: 'nordvpn',
    name: 'NordVPN',
    short: 'NV',
    bg: '#e8effe',
    color: '#2252cc',
    badge: 'PAYANT · SANS SOCKS5',
    tierType: 'paid_only',
    defaultMode: 'api_token',
    freeQuota: 'Aucun gratuit (essai mobile 7j / remboursé 30j)',
    paidPrice: 'Basic ~$2,99–$3,89/m (2 ans) · $14,99/m (renouvelle $139/an)',
    protocols: 'NordLynx (WireGuard), OpenVPN (SOCKS5 retiré en fév. 2025)',
    smtpPortsStatus: 'desktop_or_vps_only',
    smtpPortsLabel: 'Port 25 bloqué · SOCKS5 autonome retiré en 2025',
    apiTokenLabel: 'Service Credentials (via passerelle VPS)',
    apiTokenPlaceholder: 'NordVPN ne propose pas d’API proxy serverless',
    serverlessReady: false,
    summary:
      'VPN très rapide audité PwC (serveurs RAM). Attention : NordVPN a retiré son proxy SOCKS5 public en 2025 — utilisez-le sur PC/VPS, pas directement via Vercel.',
    gmailNote: 'Idéal avec Split Tunneling desktop (exclure navigateurs Gmail/Outlook).',
    setupSteps: [
      'Pour votre poste : activez le Split Tunneling dans NordVPN.',
      'Pour un serveur Vercel : montez OpenVPN/NordLynx sur un VPS relais privé + proxy SOCKS5.',
    ],
    officialUrl: 'https://nordvpn.com/',
    categories: ['paid'],
  },
  {
    key: 'decodo',
    name: 'Decodo (ex-Smartproxy)',
    short: 'DC',
    bg: '#fff3e8',
    color: '#b85a08',
    badge: 'PROXY API · 3J ESSAI',
    tierType: 'paid_only',
    defaultMode: 'http',
    defaultPort: 10001,
    freeQuota: 'Essai 3 jours (100 Mo)',
    paidPrice: 'Résidentiel dès $3,75/Go (3 Go) · PAYG $4/Go',
    protocols: 'HTTP/HTTPS/SOCKS5 + API Rotation',
    smtpPortsStatus: 'blocked_all_smtp',
    smtpPortsLabel: 'Ports 25, 110, 465 et 587 bloqués (anti-spam)',
    apiTokenLabel: 'Mot de passe Proxy Decodo',
    apiTokenPlaceholder: 'Mot de passe de votre sub-user Decodo',
    serverlessReady: true,
    summary:
      'Proxy résidentiel/ISP milieu de gamme (115M+ IPs, 99,9% succès HTTP) avec sessions sticky jusqu’à 24h et API claire.',
    gmailNote: 'Bloque l’envoi SMTP (25/465/587) comme IPRoyal, Oxylabs et Bright Data — utile uniquement pour trafic HTTP/IP.',
    setupSteps: [
      'Activez un essai 3 jours ou un plan ISP/Datacenter sur decodo.com.',
      'Entrez le host, port, username et mot de passe en mode HTTP ou SOCKS5.',
    ],
    officialUrl: 'https://decodo.com/',
    categories: ['paid', 'api_proxy'],
  },
  {
    key: 'iproyal',
    name: 'IPRoyal',
    short: 'IR',
    bg: '#fdf0f5',
    color: '#a1255d',
    badge: 'TRAFIC SANS EXP.',
    tierType: 'paid_only',
    defaultMode: 'socks5',
    defaultPort: 12321,
    freeQuota: 'Aucun gratuit',
    paidPrice: 'Résidentiel $7/Go (sans expiration) · volume $1,75–$5,25/Go',
    protocols: 'HTTP/HTTPS/SOCKS5 + API',
    smtpPortsStatus: 'blocked_all_smtp',
    smtpPortsLabel: 'Tous les ports SMTP bloqués même après KYC',
    apiTokenLabel: 'Mot de passe Proxy IPRoyal',
    apiTokenPlaceholder: 'Mot de passe proxy IPRoyal',
    serverlessReady: true,
    summary:
      'Proxy résidentiel à trafic non périssable (sessions sticky jusqu’à 7 jours). Parfait pour tests ponctuels IP/API.',
    gmailNote: 'Selon la FAQ officielle IPRoyal, les ports SMTP restent inaccessibles même après vérification KYC.',
    setupSteps: [
      'Rechargez 1 Go sans expiration sur iproyal.com.',
      'Copiez l’endpoint SOCKS5/HTTP et ses identifiants dans ce panneau.',
    ],
    officialUrl: 'https://iproyal.com/',
    categories: ['paid', 'api_proxy'],
  },
];

export type VpnConfigLike = {
  enabled: boolean;
  providerPreset: string;
  mode: string;
  apiEndpoint: string | null;
  proxyHost: string | null;
  proxyPort: number | null;
  proxyUsername: string | null;
  routingPolicy: string;
  bypassDomains: string[];
  lastTestedAt: Date | string | null;
  lastExitIp: string | null;
  lastLatencyMs: number | null;
  lastTestError: string | null;
};

export type SafeVpnConfig = VpnConfigLike & {
  hasApiToken: boolean;
  apiTokenPreview: string | null;
  hasProxyPassword: boolean;
  updatedAt: string | null;
};

export const VPN_PRESET_ENUM = z.enum([
  'custom_socks5',
  'custom_http',
  'custom_api',
  'webshare',
  'privadovpn',
  'mullvad',
  'proton',
  'windscribe',
  'hideme',
  'pia',
  'nordvpn',
  'decodo',
  'iproyal',
]);

export const ACCOUNT_VPN_MODE_ENUM = z.enum(['auto', 'always', 'never']);

export const vpnConfigSaveSchema = z.object({
  providerPreset: VPN_PRESET_ENUM.default('custom_socks5'),
  mode: z.enum(['api_token', 'socks5', 'http', 'https']).default('api_token'),
  apiEndpoint: z.string().trim().max(512).optional().or(z.literal('')),
  apiToken: z.string().max(1024).optional().or(z.literal('')),
  proxyHost: z.string().trim().toLowerCase().max(255).optional().or(z.literal('')),
  proxyPort: z.union([z.coerce.number().int().min(1).max(65535), z.literal(''), z.null()]).optional(),
  proxyUsername: z.string().trim().max(320).optional().or(z.literal('')),
  proxyPassword: z.string().max(512).optional().or(z.literal('')),
  routingPolicy: z.enum(['other_only', 'custom_only', 'all_smtp']).default('other_only'),
  bypassDomains: z.array(z.string().trim().max(120)).max(60).default(DEFAULT_BYPASS_DOMAINS),
  verifyAndActivate: z.boolean().optional().default(false),
});

export const vpnVerifyRequestSchema = z.object({
  providerPreset: VPN_PRESET_ENUM.default('custom_socks5'),
  mode: z.enum(['api_token', 'socks5', 'http', 'https']).default('api_token'),
  apiEndpoint: z.string().trim().max(512).optional().or(z.literal('')),
  apiToken: z.string().max(1024).optional().or(z.literal('')),
  proxyHost: z.string().trim().toLowerCase().max(255).optional().or(z.literal('')),
  proxyPort: z.union([z.coerce.number().int().min(1).max(65535), z.literal(''), z.null()]).optional(),
  proxyUsername: z.string().trim().max(320).optional().or(z.literal('')),
  proxyPassword: z.string().max(512).optional().or(z.literal('')),
  useSavedSecrets: z.boolean().optional().default(true),
});

export function normalizeDomainList(domains: string[]): string[] {
  const set = new Set<string>();
  for (const item of domains) {
    const clean = item.trim().toLowerCase().replace(/^@/, '').replace(/^\*\./, '');
    if (clean && clean.length <= 120 && /^[a-z0-9.-]+$/.test(clean) && clean.includes('.')) {
      set.add(clean);
    }
  }
  return Array.from(set).slice(0, 60);
}

export function maskSecretPreview(secret: string | null | undefined): string | null {
  if (!secret) return null;
  const trimmed = secret.trim();
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-3)}`;
}

export function isPresetSmtpBlocked(presetKey: string): boolean {
  const preset = VPN_PROVIDER_PRESETS.find((p) => p.key === presetKey);
  return preset?.smtpPortsStatus === 'blocked_all_smtp';
}

export function getPresetByKey(key: string | null | undefined): VpnProviderPreset | undefined {
  return VPN_PROVIDER_PRESETS.find((p) => p.key === key);
}

export function domainMatchesList(value: string | null | undefined, bypassDomains: string[]): string | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  for (const rawRule of bypassDomains) {
    const rule = rawRule.trim().toLowerCase();
    if (!rule) continue;
    if (normalized === rule || normalized.endsWith(`.${rule}`)) {
      return rule;
    }
  }
  return null;
}

export function shouldUseVpnForAccount(
  config: Pick<VpnConfigLike, 'enabled' | 'routingPolicy' | 'bypassDomains'> | null | undefined,
  account: {
    fromEmail: string;
    host: string;
    providerPreset?: string | null;
    vpnMode?: string | null;
  },
): { useVpn: boolean; reason: string; badge: 'vpn' | 'direct_excluded' | 'direct_off' } {
  const mode = (account.vpnMode || 'auto') as AccountVpnMode;

  if (!config || !config.enabled) {
    return {
      useVpn: false,
      reason: 'VPN / Proxy actuellement inactif — connexion directe.',
      badge: 'direct_off',
    };
  }

  if (mode === 'never') {
    return {
      useVpn: false,
      reason: 'Exclu manuellement sur ce compte (Direct).',
      badge: 'direct_excluded',
    };
  }

  if (mode === 'always') {
    return {
      useVpn: true,
      reason: 'Forcé via VPN / Proxy sur ce compte.',
      badge: 'vpn',
    };
  }

  if (config.routingPolicy === 'all_smtp') {
    return {
      useVpn: true,
      reason: 'Politique « Tout le trafic SMTP » active.',
      badge: 'vpn',
    };
  }

  const emailDomain = account.fromEmail.trim().toLowerCase().split('@')[1] ?? '';
  const bypass = config.bypassDomains?.length ? config.bypassDomains : DEFAULT_BYPASS_DOMAINS;
  const matchedEmailRule = domainMatchesList(emailDomain, bypass);
  if (matchedEmailRule) {
    return {
      useVpn: false,
      reason: `Domaine ${matchedEmailRule} exclu du VPN (connexion directe).`,
      badge: 'direct_excluded',
    };
  }
  const matchedHostRule = domainMatchesList(account.host, bypass);
  if (matchedHostRule) {
    return {
      useVpn: false,
      reason: `Serveur ${matchedHostRule} exclu du VPN (connexion directe).`,
      badge: 'direct_excluded',
    };
  }

  if (config.routingPolicy === 'custom_only') {
    const preset = (account.providerPreset || 'custom').toLowerCase();
    if (preset === 'custom' || preset === 'selfhosted') {
      return {
        useVpn: true,
        reason: 'Serveur SMTP personnalisé / VPS routé via VPN / Proxy.',
        badge: 'vpn',
      };
    }
    return {
      useVpn: false,
      reason: 'Fournisseur standard — direct (politique « Personnalisés uniquement »).',
      badge: 'direct_excluded',
    };
  }

  return {
    useVpn: true,
    reason: 'Autre serveur mail — routé automatiquement via VPN / Proxy.',
    badge: 'vpn',
  };
}
