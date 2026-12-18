'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { signOut } from 'next-auth/react';
import { LiveNumber, useLive } from '@/components/live/live-provider';
import {
  AlertTriangle,
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Lock,
  Mail,
  MailPlus,
  Pencil,
  Play,
  Check,
  Globe,
  Plus,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  UserCog,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { SafeSmtpAccount, SmtpPreset, SmtpPresetKey } from '@/lib/email/smtp-accounts';

type IpCheckResponse = {
  checkedAt: string;
  serverRegion: string;
  outboundIp: string | null;
  ipSource: string | null;
  envSmtpHost: string | null;
  envFromEmail: string | null;
  activeRelays: Array<{
    id: string;
    label: string;
    fromEmail: string;
    host: string;
    port: number;
    preset: string;
    senderIpOwner: string;
  }>;
  note: string;
};

type EnvStatus = {
  provider: string;
  host: string | null;
  port: number | null;
  user: string | null;
  fromEmail: string | null;
  allowedFrom: string[];
  passwordSet: boolean;
  smtpReady: boolean;
  isConsumer: boolean;
  appUrl: string | null;
  appUrlReady: boolean;
  qstashConfigured: boolean;
  webhookConfigured: boolean;
  blobConfigured: boolean;
  storageMode?: "vercel-blob" | "postgres-encrypted";
  spfInclude: string | null;
};

type DiagnosticsResponse = {
  checkedAt: string;
  webhook: {
    configured: boolean;
    endpointUrl: string;
    totalEvents: number;
    delivered: number;
    bounced: number;
    complained: number;
    lastEventAt: string | null;
    lastVerifiedAt: string | null;
    recentEvents: Array<{
      id: string;
      type: string;
      email: string;
      campaignName: string;
      reason: string | null;
      occurredAt: string;
    }>;
  };
  storage: {
    ready: boolean;
    mode: "vercel-blob" | "postgres-encrypted";
    activeAssets: number;
    storedAssetBytes: number;
    blobParts: number;
    blobPartBytes: number;
    totalImportJobs: number;
    completedImportJobs: number;
    activeImportJobs: number;
    failedImportJobs: number;
    lastVerifiedAt: string | null;
    recentImports: Array<{
      id: string;
      originalName: string;
      status: string;
      totalRows: number;
      importedCount: number;
      createdAt: string;
    }>;
  };
  realtimeTotals: {
    contacts: number;
    activeContacts: number;
    bouncedContacts: number;
    complainedContacts: number;
    campaigns: number;
  };
};

type SettingsResponse = {
  envStatus: EnvStatus;
  accounts: SafeSmtpAccount[];
  presets: SmtpPreset[];
  error?: string;
};

type AdminProfile = {
  id: string;
  email: string;
  name: string | null;
  updatedAt: string;
};

type AccountForm = {
  label: string;
  providerPreset: SmtpPresetKey;
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  dailyLimit: number;
  isDefault: boolean;
  isEnabled: boolean;
};

const PROVIDER_META: Record<SmtpPresetKey, { short: string; color: string; bg: string; helpUrl?: string; helpLabel?: string; steps?: string[] }> = {
  gmail: {
    short: 'G',
    color: '#c5221f',
    bg: '#fce8e6',
    helpUrl: 'https://myaccount.google.com/apppasswords',
    helpLabel: 'Créer un mot de passe d’application Google',
    steps: [
      'Activez la validation en 2 étapes sur votre compte Google.',
      'Cliquez sur « Créer un mot de passe d’application Google » ci-dessous.',
      'Collez le code à 16 caractères ici (les espaces sont retirés automatiquement).',
    ],
  },
  outlook: {
    short: 'O',
    color: '#0067b8',
    bg: '#e5f1fb',
    helpUrl: 'https://account.microsoft.com/security',
    helpLabel: 'Ouvrir la sécurité Microsoft',
    steps: [
      'Activez l’authentification SMTP dans les paramètres de votre boîte Outlook/Hotmail.',
      'Si la 2FA est active, générez un mot de passe d’application Microsoft.',
    ],
  },
  yahoo: {
    short: 'Y',
    color: '#5f01d1',
    bg: '#f2e7ff',
    helpUrl: 'https://login.yahoo.com/myaccount/security',
    helpLabel: 'Ouvrir la sécurité Yahoo',
    steps: [
      'Ouvrez « Sécurité du compte » dans Yahoo.',
      'Générez un mot de passe d’application puis collez-le ci-dessous.',
    ],
  },
  mailjet: {
    short: 'MJ',
    color: '#6d28d9',
    bg: '#f2ecfe',
    helpUrl: 'https://app.mailjet.com/account/apikeys',
    helpLabel: 'Clés API / SMTP Mailjet',
    steps: [
      'Créez un compte gratuit Mailjet (6 000 e-mails/mois, 200/j, 1 000 contacts, hébergement UE).',
      'Copiez votre clé API (identifiant SMTP) et votre clé secrète (mot de passe SMTP).',
      'Validez votre domaine ou adresse expéditeur dans Mailjet → Expéditeurs & Domaines.',
    ],
  },
  mailtrap: {
    short: 'MT',
    color: '#047857',
    bg: '#e6f7f0',
    helpUrl: 'https://mailtrap.io/sending/domains',
    helpLabel: 'Ouvrir Mailtrap Sending',
    steps: [
      'Gratuit permanent : 4 000 e-mails/mois (150/j, 1 domaine vérifié).',
      'Créez un domaine dans Email Sending → SMTP / API Credentials puis copiez login & mot de passe.',
    ],
  },
  zeptomail: {
    short: 'ZM',
    color: '#b91c1c',
    bg: '#feecec',
    helpUrl: 'https://www.zoho.com/zeptomail/',
    helpLabel: 'Console Zoho ZeptoMail',
    steps: [
      '1er crédit gratuit : 10 000 e-mails (valable 1 mois), puis $2,50 / 10 000.',
      'Réservé aux e-mails transactionnels (marketing interdit par Zoho).',
      'Utilisez smtp.zeptomail.eu (région UE) sur le port 587 avec vos identifiants Mail Agent.',
    ],
  },
  scaleway: {
    short: 'SW',
    color: '#4f0599',
    bg: '#f2e8fc',
    helpUrl: 'https://console.scaleway.com/transactional-email/overview',
    helpLabel: 'Scaleway TEM (France / UE)',
    steps: [
      'Cloud français souverain (RGPD). 300 e-mails/mois gratuits puis €0,25 / 1 000.',
      'Réservé aux envois transactionnels (marketing interdit par les CGU).',
      'Créez une clé API dédiée avec permission TransactionalEmail puis renseignez-la en mot de passe.',
    ],
  },
  selfhosted: {
    short: 'VP',
    color: '#0f172a',
    bg: '#e8eef5',
    helpUrl: 'https://docs.postalserver.io/',
    helpLabel: 'Documentation Postal (open-source)',
    steps: [
      'Prenez un VPS à bas prix (OVHcloud port 25 ouvert dès ~$4,54–$8,50/m, Contabo, ou Hetzner après 1 mois).',
      'Installez Postal, Mailcow ou Postfix (gratuits, open-source) + SSL Let’s Encrypt.',
      'Configurez PTR (reverse DNS), SPF, DKIM et DMARC, puis faites un warm-up progressif (2 à 4 semaines).',
    ],
  },
  workspace: {
    short: 'W',
    color: '#0b7b86',
    bg: '#e4f6f8',
    helpUrl: 'https://myaccount.google.com/apppasswords',
    helpLabel: 'Mot de passe d’application Workspace',
  },
  ovh: { short: 'OV', color: '#0B2A5B', bg: '#e8eef7', helpUrl: 'https://www.ovhcloud.com/fr/emails/', helpLabel: 'Console OVHcloud' },
  twilio_email: {
    short: 'TW',
    color: '#e21f26',
    bg: '#fff0f0',
    helpLabel: 'Configurer Twilio Comms Email API',
    steps: [
      'Renseignez votre Account SID et le nouvel Auth Token Twilio dans les champs d’accès.',
      'Utilisez une adresse expéditeur autorisée par Twilio dans la région de votre compte.',
      'Le bouton « Tester » envoie un véritable e-mail de test à l’adresse indiquée.',
    ],
  },
  ses: {
    short: 'AS',
    color: '#b45309',
    bg: '#fef3c7',
    helpUrl: 'https://console.aws.amazon.com/ses/',
    helpLabel: 'Ouvrir Amazon SES (identifiants SMTP)',
    steps: [
      'Créez des identifiants SMTP dédiés dans SES → Paramètres SMTP (différents de vos clés IAM).',
      'Demandez la sortie du mode Sandbox (200/j) pour débloquer 50 000+ e-mails/jour.',
      'Optionnel : activez une IP dédiée standard ($24,95/mois) ou un plan avec IP gérées pour isoler votre réputation.',
    ],
  },
  mailgun: {
    short: 'MG',
    color: '#c0262b',
    bg: '#fceaea',
    helpUrl: 'https://app.mailgun.com/mg/sending/',
    helpLabel: 'Ouvrir Mailgun EU (SMTP)',
    steps: [
      'Créez un domaine d’envoi dans la région EU (smtp.eu.mailgun.org — conforme RGPD).',
      'Copiez l’identifiant SMTP (ex. postmaster@…) et le mot de passe SMTP généré.',
    ],
  },
  elastic: {
    short: 'EL',
    color: '#0e7490',
    bg: '#e0f5fa',
    helpUrl: 'https://app.elasticemail.com/settings/new/smtp',
    helpLabel: 'Clés SMTP Elastic Email',
    steps: [
      'Créez des identifiants SMTP dans Elastic Email → Paramètres → SMTP.',
      'Gratuit jusqu’à 100/j ; Starter $19/m pour 50k/m avec ports 2525, 587 ou 465.',
    ],
  },
  smtp2go: {
    short: 'S2',
    color: '#0f766e',
    bg: '#e2f5f3',
    helpUrl: 'https://app.smtp2go.com/sending/users/',
    helpLabel: 'Utilisateurs SMTP2GO',
    steps: [
      'Créez un utilisateur SMTP dans Sending → SMTP Users.',
      'Le plan Pro ($75/m, 100k/m) inclut une IP dédiée avec accompagnement warm-up.',
    ],
  },
  resend: {
    short: 'RS',
    color: '#111827',
    bg: '#eef2f6',
    helpUrl: 'https://resend.com/api-keys',
    helpLabel: 'Créer une clé API Resend',
    steps: [
      'Créez une clé API sur Resend (gratuit : 100/j, 3 000/m ; Pro $20/m pour 50k).',
      'L’identifiant SMTP est exactement « resend » (prérempli automatiquement).',
    ],
  },
  mailchimp: {
    short: 'MC',
    color: '#854d0e',
    bg: '#fef9c3',
    helpUrl: 'https://mandrillapp.com/settings',
    helpLabel: 'Clés SMTP Mailchimp Transactional',
    steps: [
      'Mailchimp Free est limité à 250 contacts et 500 e-mails/mois (pas adapté à 50k/j).',
      'Pour SMTP, activez l’add-on payant Mandrill ($20 / 25k e-mails) puis créez une clé API SMTP.',
    ],
  },
  postmark: {
    short: 'PM',
    color: '#1f2937',
    bg: '#fef3c7',
    helpUrl: 'https://account.postmarkapp.com/servers',
    helpLabel: 'Serveurs SMTP Postmark',
    steps: [
      'Dans votre serveur Postmark → API Tokens, copiez le Server Token.',
      'Utilisez ce même token comme identifiant ET comme mot de passe SMTP.',
    ],
  },
  custom: { short: '✦', color: '#334155', bg: '#eef2f6' },
};

function defaultForm(preset?: SmtpPreset): AccountForm {
  const key = preset?.key ?? 'gmail';
  return {
    label: key === 'gmail' ? 'Gmail secondaire' : preset?.label.split('(')[0]?.trim() || 'Nouveau compte',
    providerPreset: key,
    host: preset?.host ?? 'smtp.gmail.com',
    port: preset?.port ?? 465,
    username: preset?.defaultUsername ?? '',
    password: '',
    fromEmail: '',
    fromName: 'Assurialis',
    replyTo: '',
    dailyLimit: preset?.dailyLimit ?? 400,
    isDefault: false,
    isEnabled: false,
  };
}

function formatDate(value: string | null) {
  if (!value) return 'Jamais testé';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

function isSimpleProvider(key: SmtpPresetKey) {
  return key === 'gmail' || key === 'outlook' || key === 'yahoo' || key === 'workspace' || key === 'ovh';
}

function normalizeSmtpPassword(key: SmtpPresetKey, raw: string) {
  if (key === 'gmail' || key === 'workspace' || key === 'yahoo' || key === 'outlook') {
    return raw.replace(/\s+/g, '');
  }
  return raw.trim();
}

export function SettingsWorkspace() {
  const router = useRouter();
  const [clearingCache, setClearingCache] = useState(false);
  const [lastCacheCleared, setLastCacheCleared] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsResponse | null>(null);
  const [diagLoading, setDiagLoading] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [testingStorage, setTestingStorage] = useState(false);
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [providerFilter, setProviderFilter] = useState<'all' | 'volume' | 'free'>('all');
  const [providerQuery, setProviderQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AccountForm>(defaultForm());
  const [showSmtpPw, setShowSmtpPw] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingMode, setSavingMode] = useState<'draft' | 'activate' | null>(null);
  const [verifyState, setVerifyState] = useState<{ status: 'idle' | 'checking' | 'ok' | 'error'; message?: string; latencyMs?: number }>({ status: 'idle' });
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingEnv, setTestingEnv] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [twilioSid, setTwilioSid] = useState('');
  const [twilioToken, setTwilioToken] = useState('');
  const [twilioConfigured, setTwilioConfigured] = useState(false);
  const [savingTwilio, setSavingTwilio] = useState(false);
  const [twilioMessage, setTwilioMessage] = useState('');

  // Quick Send state
  const [quickAccount, setQuickAccount] = useState('env');
  const [quickTo, setQuickTo] = useState('');
  const [quickSubject, setQuickSubject] = useState('');
  const [quickBody, setQuickBody] = useState('');
  const [quickSending, setQuickSending] = useState(false);

  // Admin Login Account edit state
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showAdminPw, setShowAdminPw] = useState(false);
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [ipCheck, setIpCheck] = useState<IpCheckResponse | null>(null);
  const [checkingIp, setCheckingIp] = useState(false);
  const { live } = useLive();

  const checkServerIp = useCallback(async () => {
    setCheckingIp(true);
    try {
      const res = await fetch('/api/settings/ip-check', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as IpCheckResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Vérification IP impossible.');
      setIpCheck(json);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erreur lors du diagnostic IP.');
    } finally {
      setCheckingIp(false);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [smtpRes, accountRes, providersRes] = await Promise.all([
        fetch('/api/settings/smtp', { cache: 'no-store' }),
        fetch('/api/settings/account', { cache: 'no-store' }),
        fetch('/api/settings/providers', { cache: 'no-store' }),
      ]);
      const payload = (await smtpRes.json().catch(() => ({}))) as SettingsResponse;
      const providerPayload = (await providersRes.json().catch(() => ({}))) as { providers?: { channel: string; provider: string; configured: boolean; isDefault: boolean }[] };
      setTwilioConfigured(Boolean(providerPayload.providers?.some((item) => item.channel === 'sms' && item.provider === 'twilio' && item.configured && item.isDefault)));
      setData(payload);
      if (payload.envStatus?.fromEmail && !testTo) {
        setTestTo(payload.envStatus.fromEmail);
      }
      if (accountRes.ok) {
        const acc = (await accountRes.json().catch(() => ({}))) as { user?: AdminProfile };
        if (acc.user) {
          setAdminProfile(acc.user);
          setAdminName(acc.user.name ?? 'Administrateur Assurialis');
          setAdminEmail(acc.user.email);
        }
      }
    } catch {
      toast.error('Impossible de charger les paramètres.');
    } finally {
      setLoading(false);
    }
  }, [testTo]);

  const loadDiagnostics = useCallback(async (silent = false) => {
    if (!silent) setDiagLoading(true);
    try {
      const res = await fetch("/api/settings/diagnostics", { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as DiagnosticsResponse;
        setDiagnostics(json);
      }
    } catch {
      if (!silent) toast.error("Impossible de charger les diagnostics temps réel.");
    } finally {
      if (!silent) setDiagLoading(false);
    }
  }, []);

  async function testWebhookSignature() {
    setTestingWebhook(true);
    try {
      const res = await fetch("/api/settings/webhook/test", { method: "POST" });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; latencyMs?: number };
      if (!res.ok || !payload.ok) {
        toast.error(payload.error || "Test webhook échoué.");
        return;
      }
      toast.success("Signature HMAC-SHA256 vérifiée", {
        description: "Le webhook rejette les signatures invalides (" + (payload.latencyMs ?? 0) + " ms · dry-run sans donnée factice).",
      });
      await loadDiagnostics(true);
    } finally {
      setTestingWebhook(false);
    }
  }

  async function testStorageRoundtrip() {
    setTestingStorage(true);
    try {
      const res = await fetch("/api/settings/storage/test", { method: "POST" });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; mode?: string; latencyMs?: number; bytesVerified?: number };
      if (!res.ok || !payload.ok) {
        toast.error(payload.error || "Test du stockage échoué.");
        return;
      }
      toast.success("Stockage chiffré vérifié (lecture/écriture/suppression)", {
        description: (payload.mode === "vercel-blob" ? "Vercel Blob" : "SQL chiffré") + " · " + (payload.bytesVerified ?? 128) + " o intacts en " + (payload.latencyMs ?? 0) + " ms.",
      });
      await loadDiagnostics(true);
    } finally {
      setTestingStorage(false);
    }
  }

  useEffect(() => {
    void load();
    void loadDiagnostics();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadDiagnostics(true);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, saving]);

  function openCreate(presetKey: SmtpPresetKey = 'gmail') {
    const preset = data?.presets.find((p) => p.key === presetKey);
    setEditingId(null);
    setForm(defaultForm(preset));
    setProviderQuery('');
    setVerifyState({ status: 'idle' });
    setShowSmtpPw(false);
    setShowAdvanced(!preset?.host);
    setModalOpen(true);
  }

  function openEdit(account: SafeSmtpAccount) {
    const rawKey = (account.providerPreset as SmtpPresetKey) || 'custom';
    const presetKey: SmtpPresetKey = rawKey in PROVIDER_META ? rawKey : 'custom';
    setEditingId(account.id);
    setForm({
      label: account.label,
      providerPreset: presetKey,
      host: account.host,
      port: account.port,
      username: account.username,
      password: '',
      fromEmail: account.fromEmail,
      fromName: account.fromName,
      replyTo: account.replyTo ?? '',
      dailyLimit: account.dailyLimit,
      isDefault: account.isDefault,
      isEnabled: account.isEnabled,
    });
    if (account.lastTestError) {
      setVerifyState({ status: 'error', message: account.lastTestError });
    } else if (account.isEnabled && account.lastTestedAt) {
      setVerifyState({ status: 'ok', message: `Vérifié le ${formatDate(account.lastTestedAt)} — compte actif.` });
    } else {
      setVerifyState({ status: 'idle' });
    }
    setShowSmtpPw(false);
    setShowAdvanced(false);
    setModalOpen(true);
  }

  function applyPreset(presetKey: SmtpPresetKey) {
    const preset = data?.presets.find((p) => p.key === presetKey);
    setVerifyState({ status: 'idle' });
    setForm((curr) => ({
      ...curr,
      providerPreset: presetKey,
      host: preset?.host ?? '',
      port: preset?.port ?? curr.port,
      dailyLimit: preset?.dailyLimit ?? curr.dailyLimit,
      username: preset?.defaultUsername
        ? preset.defaultUsername
        : (preset?.mirrorFromEmail || isSimpleProvider(presetKey))
          ? (curr.fromEmail.trim().toLowerCase() || '')
          : '',
      label: editingId ? curr.label : (presetKey === 'gmail' ? 'Gmail secondaire' : preset?.label.split('(')[0]?.trim() || curr.label),
    }));
    if (!preset?.host) setShowAdvanced(true);
  }

  async function verifyLiveInModal() {
    const cleanHost = form.host.trim().toLowerCase();
    const cleanUser = form.username.trim() || (isSimpleProvider(form.providerPreset) ? form.fromEmail.trim().toLowerCase() : '');
    const normalizedPw = normalizeSmtpPassword(form.providerPreset, form.password);
    if (!cleanHost) {
      setVerifyState({ status: 'error', message: 'Indiquez le serveur SMTP (hôte) avant de tester.' });
      setShowAdvanced(true);
      return;
    }
    if (!cleanUser) {
      setVerifyState({ status: 'error', message: 'Renseignez l’identifiant SMTP requis pour ce fournisseur.' });
      return;
    }
    if (!normalizedPw && editingId) {
      setVerifyState({ status: 'checking' });
      try {
        const res = await fetch(`/api/settings/smtp/${editingId}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            providerPreset: form.providerPreset,
            host: cleanHost,
            port: Number(form.port),
            username: cleanUser,
            fromEmail: form.fromEmail,
            fromName: form.fromName,
            label: form.label,
            dailyLimit: Number(form.dailyLimit),
            replyTo: form.replyTo,
            verifyAndActivate: true,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          setVerifyState({ status: 'error', message: typeof json.error === 'string' ? json.error : 'Échec de vérification.' });
          await load();
          return;
        }
        setForm((curr) => ({ ...curr, isEnabled: true }));
        setVerifyState({ status: 'ok', latencyMs: json.latencyMs, message: `Connexion réussie en ${json.latencyMs ?? '—'} ms — compte actif !` });
        toast.success('Expéditeur vérifié et activé en temps réel !');
        await load();
      } catch (error) {
        setVerifyState({ status: 'error', message: error instanceof Error ? error.message : 'Erreur réseau.' });
      }
      return;
    }
    if (normalizedPw.length < 4) {
      setVerifyState({ status: 'error', message: 'Saisissez le mot de passe d’application ou la clé API SMTP (min. 4 caractères).' });
      return;
    }

    setVerifyState({ status: 'checking' });
    try {
      const res = await fetch('/api/settings/smtp/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          providerPreset: form.providerPreset,
          host: cleanHost,
          port: Number(form.port),
          username: cleanUser,
          password: normalizedPw,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setVerifyState({ status: 'error', message: typeof json.error === 'string' ? json.error : 'Connexion refusée.' });
        return;
      }
      setVerifyState({
        status: 'ok',
        latencyMs: json.latencyMs,
        message: json.message || `Connexion réussie en ${json.latencyMs} ms — prêt à activer !`,
      });
    } catch (error) {
      setVerifyState({ status: 'error', message: error instanceof Error ? error.message : 'Erreur lors de la vérification.' });
    }
  }

  async function saveAccount(event: FormEvent<HTMLFormElement>, mode: 'draft' | 'activate' = 'activate') {
    event.preventDefault();
    const cleanHost = form.host.trim().toLowerCase();
    const cleanUser = form.username.trim() || (isSimpleProvider(form.providerPreset) ? form.fromEmail.trim().toLowerCase() : '');
    const normalizedPw = normalizeSmtpPassword(form.providerPreset, form.password);

    if (!cleanHost) {
      setShowAdvanced(true);
      setVerifyState({ status: 'error', message: 'Le nom d’hôte SMTP est requis.' });
      return;
    }
    if (!cleanUser) {
      setVerifyState({ status: 'error', message: 'L’identifiant SMTP est requis pour ce fournisseur.' });
      return;
    }
    if (!editingId && normalizedPw.length < 4) {
      setVerifyState({ status: 'error', message: 'Saisissez le mot de passe d’application ou la clé API SMTP.' });
      return;
    }

    setSaving(true);
    setSavingMode(mode);
    if (mode === 'activate') {
      setVerifyState({ status: 'checking' });
    }
    try {
      const verifyAndActivate = mode === 'activate';
      const payload = editingId
        ? {
            label: form.label,
            providerPreset: form.providerPreset,
            host: cleanHost,
            port: Number(form.port),
            username: cleanUser,
            ...(normalizedPw ? { password: normalizedPw } : {}),
            fromEmail: form.fromEmail,
            fromName: form.fromName,
            replyTo: form.replyTo,
            dailyLimit: Number(form.dailyLimit),
            isDefault: form.isDefault,
            isEnabled: verifyAndActivate ? true : false,
            verifyAndActivate,
          }
        : {
            ...form,
            host: cleanHost,
            username: cleanUser,
            port: Number(form.port),
            dailyLimit: Number(form.dailyLimit),
            password: normalizedPw,
            isEnabled: false,
            verifyAndActivate,
          };
      const res = await fetch(editingId ? `/api/settings/smtp/${editingId}` : '/api/settings/smtp', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = typeof json.error === 'string' ? json.error : 'Enregistrement impossible.';
        setVerifyState({ status: 'error', message: msg });
        if (editingId) await load();
        throw new Error(msg);
      }
      if (json.verified) {
        toast.success(`Expéditeur vérifié et démarré (Actif)${json.latencyMs ? ` en ${json.latencyMs} ms` : ''} !`);
      } else {
        toast.success(editingId ? 'Modifications enregistrées (compte Inactif jusqu’au test).' : 'Expéditeur enregistré en Inactif — cliquez sur « Démarrer » après vérification.');
      }
      setModalOpen(false);
      await load();
    } catch (error) {
      toast.error(mode === 'activate' ? 'Activation bloquée (accès invalide)' : 'Erreur d’enregistrement', {
        description: error instanceof Error ? error.message : 'Vérifiez les informations saisies.',
      });
    } finally {
      setSaving(false);
      setSavingMode(null);
    }
  }

  async function toggleAccountActive(account: SafeSmtpAccount, activate: boolean) {
    setTogglingId(account.id);
    try {
      const res = await fetch(`/api/settings/smtp/${account.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(
          activate ? { verifyAndActivate: true } : { isEnabled: false },
        ),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(typeof json.error === 'string' ? json.error : 'Action impossible.');
      }
      if (activate) {
        toast.success(`${account.fromEmail} vérifié et démarré (Actif)${json.latencyMs ? ` · ${json.latencyMs} ms` : ''} !`);
      } else {
        toast.success(`${account.fromEmail} mis en Inactif.`);
      }
      await load();
    } catch (error) {
      toast.error(activate ? 'Impossible de démarrer (accès refusé)' : 'Erreur', {
        description: error instanceof Error ? error.message : 'Vérifiez les identifiants SMTP.',
      });
      await load();
    } finally {
      setTogglingId(null);
    }
  }

  async function saveAdminAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword && newPassword !== confirmPassword) {
      toast.error('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    const emailChanged = adminProfile ? adminEmail.trim().toLowerCase() !== adminProfile.email.toLowerCase() : false;
    const passwordChanged = Boolean(newPassword.trim());
    if ((emailChanged || passwordChanged) && !currentPassword) {
      toast.error('Entrez votre mot de passe actuel pour modifier l’e-mail ou le mot de passe.');
      return;
    }
    setSavingAdmin(true);
    try {
      const res = await fetch('/api/settings/account', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          currentPassword: currentPassword || '',
          name: adminName,
          email: adminEmail,
          newPassword: newPassword || '',
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Mise à jour impossible.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (json.mustRelogin) {
        toast.success('Identifiants mis à jour ! Reconnectez-vous avec votre nouvel e-mail / mot de passe.');
        setTimeout(() => { void signOut({ callbackUrl: '/login' }); }, 1400);
      } else {
        toast.success('Nom d’utilisateur mis à jour !');
        await load();
        router.refresh();
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erreur lors de la mise à jour.');
    } finally {
      setSavingAdmin(false);
    }
  }

  async function deleteAccount(account: SafeSmtpAccount) {
    if (!window.confirm(`Supprimer le compte d’envoi ${account.fromEmail} ? Les campagnes associées resteront conservées.`)) return;
    try {
      const res = await fetch(`/api/settings/smtp/${account.id}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Suppression impossible.');
      toast.success('Compte supprimé.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erreur lors de la suppression.');
    }
  }

  async function testAccount(account: SafeSmtpAccount) {
    const recipient = window.prompt('Envoyer l’e-mail de test vers :', testTo || account.fromEmail);
    if (!recipient) return;
    setTestingId(account.id);
    try {
      const res = await fetch(`/api/settings/smtp/${account.id}/test`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: recipient.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Échec du test.');
      toast.success(`Test réussi — ${account.fromEmail} est vérifié et actif !`);
      await load();
    } catch (error) {
      toast.error(account.providerPreset === 'twilio_email' ? 'Échec du test Twilio Email' : 'Échec du test SMTP', { description: error instanceof Error ? error.message : 'Vérifiez les identifiants et l’adresse expéditeur.' });
      await load();
    } finally {
      setTestingId(null);
    }
  }

  async function testEnvSmtp() {
    if (!testTo.trim()) {
      toast.error('Indiquez une adresse de destination.');
      return;
    }
    setTestingEnv(true);
    try {
      const res = await fetch('/api/settings/smtp/test-env', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: testTo.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Le test SMTP serveur a échoué.');
      toast.success(json.message || 'Test SMTP réussi.');
    } catch (error) {
      toast.error('Échec du test SMTP serveur', { description: error instanceof Error ? error.message : 'Vérifiez les variables Vercel.' });
    } finally {
      setTestingEnv(false);
    }
  }

  async function saveTwilioSms(event: FormEvent) {
    event.preventDefault();
    setSavingTwilio(true);
    setTwilioMessage('');
    try {
      const response = await fetch('/api/settings/providers', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ channel: 'sms', provider: 'twilio', isDefault: true, credentials: JSON.stringify({ accountSid: twilioSid.trim(), authToken: twilioToken }) }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? 'Impossible d’enregistrer les identifiants Twilio.');
      setTwilioSid('');
      setTwilioToken('');
      setTwilioConfigured(true);
      setTwilioMessage('Identifiants Twilio enregistrés de façon chiffrée. Vous pouvez les utiliser pour envoyer des SMS depuis Campagnes SMS.');
    } catch (error) {
      setTwilioMessage(error instanceof Error ? error.message : 'Échec de l’enregistrement Twilio.');
    } finally {
      setSavingTwilio(false);
    }
  }

  async function sendQuickMail(event: FormEvent) {
    event.preventDefault();
    setQuickSending(true);
    try {
      const res = await fetch('/api/settings/smtp/quick-send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accountId: quickAccount, to: quickTo, subject: quickSubject, bodyText: quickBody }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'Envoi impossible.');
      toast.success(`E-mail envoyé depuis ${json.from} vers ${json.to} !`);
      setQuickTo('');
      setQuickSubject('');
      setQuickBody('');
    } catch (error) {
      toast.error('Envoi rapide échoué', { description: error instanceof Error ? error.message : 'Vérifiez le compte sélectionné.' });
    } finally {
      setQuickSending(false);
    }
  }

  const env = data?.envStatus;
  const activePreset = data?.presets.find((p) => p.key === form.providerPreset);
  const activeMeta = PROVIDER_META[form.providerPreset] ?? PROVIDER_META.custom;

  async function clearAppCache() {
    setClearingCache(true);
    try {
      const res = await fetch('/api/settings/cache', { method: 'POST' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Impossible de vider le cache serveur.');
      try {
        sessionStorage.clear();
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('assurialis') || key.startsWith('cache:')) localStorage.removeItem(key);
        }
        if ('caches' in window) {
          const names = await window.caches.keys();
          await Promise.all(names.map((name) => window.caches.delete(name)));
        }
      } catch {
        // Ignore browser storage restrictions
      }
      router.refresh();
      await load();
      const timeLabel = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
      setLastCacheCleared(timeLabel);
      toast.success(`Cache vidé et données actualisées (${timeLabel}) !`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erreur lors du nettoyage du cache.');
    } finally {
      setClearingCache(false);
    }
  }

  const enabledDbAccounts = (data?.accounts ?? []).filter((a) => a.isEnabled);
  const envExtraCap = env?.smtpReady && !enabledDbAccounts.some((a) => a.fromEmail === env.fromEmail) ? 400 : 0;
  const totalAccounts = enabledDbAccounts.length + (envExtraCap ? 1 : 0);
  const totalCapacity = enabledDbAccounts.reduce((sum, a) => sum + a.dailyLimit, 0) + envExtraCap;

  return (
    <motion.div
      className="page-wrap settings-page"
      initial={{ opacity: 0, y: 7 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <div className="page-heading">
        <div>
          <div className="eyebrow text-teal"><span className="eyebrow-dot" /> COMPTES D’ENVOI & SÉCURITÉ</div>
          <h1>Envoyez plus d’e-mails en toute simplicité.</h1>
          <p>Ajoutez plusieurs boîtes Gmail, Outlook, Yahoo, Mailjet ou relais haut volume (Amazon SES, Mailgun, VPS Postal), et gérez vos identifiants. Twilio Comms Email API est disponible pour les e-mails et Twilio Messaging pour les SMS.</p>
        </div>
        <div className="heading-actions">
          <button type="button" className="button-secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'campaign-spin' : ''} /> Actualiser
          </button>
          <button type="button" className="button-primary" onClick={() => openCreate('gmail')}>
            <MailPlus size={16} /> Ajouter un e-mail d’envoi
          </button>
        </div>
      </div>

      <form className="card-surface settings-card" onSubmit={saveTwilioSms}>
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">TWILIO · SMS</span>
            <h2>Identifiants d’envoi SMS {twilioConfigured ? '· configurés' : ''}</h2>
            <p>Ajoutez votre Account SID et Auth Token Twilio. Ils sont chiffrés à l’enregistrement et réutilisés par Campagnes SMS.</p>
          </div>
          <Send size={20} />
        </div>
        <div className="settings-form-grid">
          <div className="form-field">
            <label htmlFor="settings-twilio-sid">Account SID</label>
            <input id="settings-twilio-sid" autoComplete="off" required value={twilioSid} onChange={(event) => setTwilioSid(event.target.value)} placeholder="AC…" />
          </div>
          <div className="form-field">
            <label htmlFor="settings-twilio-token">Auth Token</label>
            <input id="settings-twilio-token" type="password" autoComplete="new-password" required value={twilioToken} onChange={(event) => setTwilioToken(event.target.value)} placeholder={twilioConfigured ? 'Saisir uniquement pour remplacer le token' : 'Votre token Twilio'} />
          </div>
        </div>
        <div className="settings-card-actions">
          <button type="submit" className="button-primary" disabled={savingTwilio || !twilioSid.trim() || !twilioToken}>
            {savingTwilio ? <LoaderCircle size={15} className="campaign-spin" /> : <Lock size={15} />}
            {savingTwilio ? 'Enregistrement…' : twilioConfigured ? 'Mettre à jour Twilio' : 'Enregistrer Twilio'}
          </button>
          {twilioMessage && <span role="status" className="settings-inline-message">{twilioMessage}</span>}
        </div>
      </form>

      {/* Live Capacity KPI Strip */}
      <div className="settings-kpi-strip">
        <div className="settings-kpi-card card-surface">
          <span className="settings-kpi-icon kpi-navy"><Mail size={20} /></span>
          <div>
            <strong>{totalAccounts}</strong>
            <small>Compte(s) d’envoi actif(s)</small>
          </div>
        </div>
        <div className="settings-kpi-card card-surface">
          <span className="settings-kpi-icon kpi-teal"><Sparkles size={20} /></span>
          <div>
            <strong>{totalCapacity.toLocaleString('fr-FR')}</strong>
            <small>Capacité estimée / jour</small>
          </div>
        </div>
        <div className="settings-kpi-card card-surface">
          <span className="settings-kpi-icon kpi-green"><ShieldCheck size={20} /></span>
          <div>
            <strong>{totalAccounts > 1 ? 'Rotation active' : 'Direct prêt'}</strong>
            <small>Chiffrement AES-256-GCM · Sans domaine</small>
          </div>
        </div>
      </div>

      {/* Multiple SMTP Accounts — Moved right to the top for clarity */}
      <section className="card-surface settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">MULTI-EXPÉDITEURS SMTP</span>
            <h2>Mes adresses d’envoi ({data?.accounts.length ?? 0})</h2>
            <p>Cliquez sur « Modifier » pour changer l’adresse e-mail, le nom affiché ou le mot de passe d’application à tout moment.</p>
          </div>
          <button type="button" className="button-primary" onClick={() => openCreate('gmail')}>
            <Plus size={15} /> Nouveau compte
          </button>
        </div>

        {data?.error && (
          <div className="campaign-error-banner">
            <AlertTriangle size={15} />
            <span>{data.error}</span>
          </div>
        )}

        {loading && !data ? (
          <div className="campaign-loading"><LoaderCircle size={17} className="campaign-spin" /> Chargement des comptes…</div>
        ) : data && data.accounts.length > 0 ? (
          <div className="settings-accounts-list">
            {data.accounts.map((account) => {
              const pMeta = PROVIDER_META[(account.providerPreset as SmtpPresetKey) || 'custom'] ?? PROVIDER_META.custom;
              return (
                <article key={account.id} className={`settings-account-row ${account.isEnabled ? '' : 'account-disabled'}`}>
                  <div className="settings-account-icon" style={{ background: pMeta.bg, color: pMeta.color, fontWeight: 800, fontSize: 15 }}>
                    {pMeta.short}
                  </div>
                  <div className="settings-account-body">
                    <div className="settings-account-title">
                      <strong>{account.fromName} · {account.fromEmail}</strong>
                      {account.isDefault && <span className="account-badge badge-default"><Star size={11} /> Par défaut</span>}
                      {account.isEnabled ? (
                        <span className="pill pill-green">
                          {account.lastTestedAt && !account.lastTestError ? 'Actif · Vérifié' : 'Actif'}
                        </span>
                      ) : account.lastTestError ? (
                        <span className="pill pill-danger-soft">Inactif · Erreur</span>
                      ) : (
                        <span className="pill pill-amber">Inactif · À vérifier</span>
                      )}
                    </div>
                    <p>
                      <b>{account.label}</b> · {account.host}:{account.port} · Login : <code>{account.username}</code> · Plafond <strong>{account.dailyLimit.toLocaleString('fr-FR')}</strong>/jour
                      {(() => {
                        const liveAcc = live?.smtp.accounts.find((a) => a.id === account.id);
                        if (!liveAcc) return null;
                        return (
                          <span className="settings-live-quota live-tabular">
                            {' · '}
                            <strong><LiveNumber value={liveAcc.remainingToday} /></strong> restants aujourd’hui
                            ({liveAcc.sentToday} envoyé{liveAcc.sentToday > 1 ? 's' : ''})
                          </span>
                        );
                      })()}
                    </p>
                    <small className={account.lastTestError ? 'test-err' : account.lastTestedAt && account.isEnabled ? 'test-ok' : ''}>
                      {account.lastTestError
                        ? `Accès refusé (${formatDate(account.lastTestedAt)}) : ${account.lastTestError}`
                        : account.lastTestedAt
                          ? `Vérifié en temps réel le ${formatDate(account.lastTestedAt)}`
                          : 'Inactif — cliquez sur « Démarrer » pour vérifier l’accès SMTP et l’activer'}
                    </small>
                  </div>
                  <div className="settings-account-actions">
                    {account.isEnabled ? (
                      <button
                        type="button"
                        className="button-secondary smtp-stop-btn"
                        onClick={() => void toggleAccountActive(account, false)}
                        disabled={togglingId === account.id}
                      >
                        {togglingId === account.id ? <LoaderCircle size={14} className="campaign-spin" /> : <Square size={13} />} Arrêter
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="button-primary smtp-start-btn"
                        onClick={() => void toggleAccountActive(account, true)}
                        disabled={togglingId === account.id}
                      >
                        {togglingId === account.id ? <LoaderCircle size={14} className="campaign-spin" /> : <Play size={13} />} Démarrer
                      </button>
                    )}
                    <button type="button" className="button-secondary" onClick={() => void testAccount(account)} disabled={testingId === account.id}>
                      {testingId === account.id ? <LoaderCircle size={14} className="campaign-spin" /> : <Send size={14} />} Tester
                    </button>
                    <button type="button" className="button-secondary" onClick={() => openEdit(account)}>
                      <Pencil size={14} /> Modifier
                    </button>
                    <button type="button" className="icon-btn-danger" onClick={() => void deleteAccount(account)} title="Supprimer" aria-label="Supprimer">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="settings-empty-pro">
            <div className="settings-empty-icon"><MailPlus size={26} /></div>
            <h3>Ajoutez vos boîtes d’envoi pour multiplier votre volume</h3>
            <p>Votre compte principal (<strong>{env?.fromEmail || 'non défini'}</strong>) fonctionne déjà. Ajoutez Gmail, Mailjet (6 000/m gratuits) ou un relais haut volume : la rotation automatique répartira vos campagnes.</p>
            <div className="settings-provider-grid-sm">
              {(['gmail', 'mailjet', 'mailtrap', 'ses', 'twilio_email', 'mailgun', 'smtp2go', 'selfhosted'] as SmtpPresetKey[]).map((key) => {
                const labelMap: Partial<Record<SmtpPresetKey, string>> = {
                  gmail: 'Gmail',
                  mailjet: 'Mailjet',
                  mailtrap: 'Mailtrap',
                  ses: 'Amazon SES',
                  twilio_email: 'Twilio Email API',
                  mailgun: 'Mailgun EU',
                  smtp2go: 'SMTP2GO',
                  selfhosted: 'VPS Postal',
                };
                return (
                  <button key={key} type="button" className="provider-quick-btn" onClick={() => openCreate(key)}>
                    <span style={{ background: (PROVIDER_META[key] ?? PROVIDER_META.custom!).bg, color: (PROVIDER_META[key] ?? PROVIDER_META.custom!).color }}>{(PROVIDER_META[key] ?? PROVIDER_META.custom!).short}</span>
                    <strong>{labelMap[key] ?? key}</strong>
                    <small>+ Ajouter</small>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Real Sending IP & Relay Diagnostic Card */}
      <section className="card-surface settings-card ip-relay-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">ADRESSE IP D’ENVOI &amp; RELAIS SMTP</span>
            <h2>Contrôler mon adresse IP d’envoi</h2>
            <p>
              Vérifiez l’IP publique réelle du serveur et choisissez un relais SMTP dédié si vous souhaitez envoyer depuis une autre adresse IP que Gmail.
            </p>
          </div>
          <button type="button" className="button-secondary" onClick={() => void checkServerIp()} disabled={checkingIp}>
            {checkingIp ? <LoaderCircle size={15} className="campaign-spin" /> : <Globe size={15} />}
            {checkingIp ? 'Diagnostic…' : 'Vérifier mon IP serveur'}
          </button>
        </div>

        <div className="ip-honest-banner">
          <AlertTriangle size={16} />
          <div>
            <strong>Fonctionnement réel ({ipCheck?.serverRegion || 'cdg1'}) :</strong> Les envois partent directement vers le serveur SMTP sélectionné. Pour utiliser une adresse IP distincte de Gmail ou de votre fournisseur actuel, connectez un relais dédié (Mailjet, Amazon SES ou votre propre VPS SMTP).
          </div>
        </div>

        {ipCheck && (
          <div className="ip-live-result">
            <div className="ip-live-grid">
              <div>
                <span>IP publique serveur</span>
                <strong className="live-tabular">{ipCheck.outboundIp || 'Indisponible'}</strong>
                <small>{ipCheck.ipSource ? `Vercel ${ipCheck.serverRegion} (${ipCheck.ipSource})` : 'Hors ligne / bloqué'}</small>
              </div>
              <div>
                <span>Région Vercel</span>
                <strong>{ipCheck.serverRegion}</strong>
                <small>Diagnostic : {new Intl.DateTimeFormat('fr-FR', { timeStyle: 'medium' }).format(new Date(ipCheck.checkedAt))}</small>
              </div>
              <div>
                <span>Serveur SMTP principal</span>
                <strong>{ipCheck.envSmtpHost || 'Aucun'}</strong>
                <small>{ipCheck.envFromEmail || 'Utilisez les comptes ci-dessus'}</small>
              </div>
            </div>
            {ipCheck.activeRelays.length > 0 && (
              <div className="ip-relay-owners">
                <div className="ip-relay-owners-title">IP vue par les destinataires pour vos comptes actifs :</div>
                {ipCheck.activeRelays.map((r) => (
                  <div key={r.id} className="ip-relay-owner-row">
                    <strong>{r.fromEmail}</strong>
                    <span>{r.host}:{r.port}</span>
                    <em>{r.senderIpOwner}</em>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="ip-options-grid">
          <div className="ip-option-card">
            <div className="ip-option-badge is-free">GRATUIT PERMANENT</div>
            <h3>Mailjet SMTP Relay</h3>
            <p>Meilleur quota gratuit mensuel permanent avec relais SMTP et API inclus. Change l’IP d’envoi (UE/RGPD) sans carte bancaire.</p>
            <ul>
              <li>6 000 e-mails / mois (200 / jour)</li>
              <li>Hôte : <code>in-v3.mailjet.com:587</code></li>
              <li>1 000 contacts + API / SMTP inclus</li>
            </ul>
            <button type="button" className="button-secondary" onClick={() => openCreate('mailjet')}>
              <Plus size={14} /> Connecter Mailjet
            </button>
          </div>

          <div className="ip-option-card is-recommended">
            <div className="ip-option-badge is-paid">MEILLEUR PRIX · 50K+/J</div>
            <h3>Amazon SES + IP Dédiée</h3>
            <p>Le relais géré le moins cher du marché pour 50 000+ e-mails/jour (~$150/m pour 1,5 M) avec réputation isolée.</p>
            <ul>
              <li>$0,10–$0,16 / 1 000 e-mails</li>
              <li>IP dédiée standard dès $24,95/mois</li>
              <li>Sandbox 200/j à lever dans la console AWS</li>
            </ul>
            <button type="button" className="button-primary" onClick={() => openCreate('ses')}>
              <Plus size={14} /> Connecter Amazon SES
            </button>
          </div>

          <div className="ip-option-card">
            <div className="ip-option-badge is-alt">ULTRA-ÉCO · SELF-HOSTED</div>
            <h3>VPS Postal / Postfix</h3>
            <p>Votre propre serveur d’envoi open-source sur un VPS à bas prix — aucun abonnement SaaS par e-mail.</p>
            <ul>
              <li>OVHcloud VPS (port 25 ouvert dès ~$4,54–$8,50/m)</li>
              <li>Postal / Mailcow / Postfix (100% gratuits)</li>
              <li>PTR + SPF/DKIM/DMARC + warm-up 2–4 sem.</li>
            </ul>
            <button type="button" className="button-secondary" onClick={() => openCreate('selfhosted')}>
              <Plus size={14} /> Connecter mon VPS
            </button>
          </div>
        </div>

      </section>

      {/* Admin Login Email, Username & Password Management */}
      <section className="card-surface settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">ACCÈS ADMINISTRATEUR</span>
            <h2>Modifier mon nom d’utilisateur, e-mail et mot de passe</h2>
            <p>
              Compte connecté actuellement : <strong>{adminProfile?.name || 'Administrateur'}</strong> ({adminProfile?.email || '—'}). Le nom d’utilisateur peut être modifié immédiatement ; le mot de passe actuel n’est requis que pour changer l’e-mail ou le mot de passe.
            </p>
          </div>
          <UserCog size={20} />
        </div>
        <form className="settings-form" onSubmit={(e) => void saveAdminAccount(e)}>
          <div className="settings-form-grid">
            <div className="form-field">
              <label htmlFor="admin-name">Nom d’utilisateur (affiché dans l’application)</label>
              <input id="admin-name" required minLength={2} maxLength={120} value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Ex. Assurialis Admin" />
            </div>
            <div className="form-field">
              <label htmlFor="admin-email">E-mail de connexion</label>
              <input id="admin-email" type="email" required value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="votre@email.com" />
            </div>
            <div className="form-field">
              <label htmlFor="admin-new-pw">Nouveau mot de passe (optionnel · min. 8 car.)</label>
              <div className="pw-input-wrap">
                <input
                  id="admin-new-pw"
                  type={showAdminPw ? 'text' : 'password'}
                  minLength={8}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Laisser vide pour garder l’actuel"
                />
                <button type="button" className="pw-eye-btn" onClick={() => setShowAdminPw((v) => !v)} aria-label="Afficher ou masquer">
                  {showAdminPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <div className="form-field">
              <label htmlFor="admin-confirm-pw">Confirmer le nouveau mot de passe</label>
              <input
                id="admin-confirm-pw"
                type={showAdminPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Répétez le nouveau mot de passe"
              />
            </div>
          </div>
          <div className="settings-confirm-bar">
            <div className="form-field" style={{ flex: 1, minWidth: 240 }}>
              <label htmlFor="admin-cur-pw"><Lock size={13} style={{ verticalAlign: '-2px', marginRight: 4 }} />Mot de passe actuel (requis uniquement pour changer l’e-mail ou le mot de passe)</label>
              <input
                id="admin-cur-pw"
                type={showAdminPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Facultatif pour changer seulement le nom d’utilisateur"
              />
            </div>
            <button type="submit" className="button-primary" disabled={savingAdmin}>
              {savingAdmin ? <LoaderCircle size={15} className="campaign-spin" /> : <CheckCircle2 size={15} />}
              Enregistrer mon profil
            </button>
          </div>
        </form>
      </section>

      {/* Quick Send 1-to-1 Card */}
      <section className="card-surface settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">ENVOI RAPIDE IMMÉDIAT</span>
            <h2>Envoyer un e-mail maintenant</h2>
            <p>Envoyez un devis, une relance ou un test en 5 secondes depuis n’importe quel compte actif.</p>
          </div>
          <Send size={19} />
        </div>
        <form className="settings-form" onSubmit={(e) => void sendQuickMail(e)}>
          <div className="settings-form-grid">
            <div className="form-field">
              <label htmlFor="qs-from">Compte expéditeur</label>
              <select id="qs-from" value={quickAccount} onChange={(e) => setQuickAccount(e.target.value)}>
                {env?.smtpReady && <option value="env">{env.fromEmail} (Principal serveur)</option>}
                {enabledDbAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.fromEmail} · {a.label}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="qs-to">Destinataire</label>
              <input id="qs-to" type="email" required value={quickTo} onChange={(e) => setQuickTo(e.target.value)} placeholder="client@exemple.fr" />
            </div>
          </div>
          <div className="form-field">
            <label htmlFor="qs-subject">Objet</label>
            <input id="qs-subject" required value={quickSubject} onChange={(e) => setQuickSubject(e.target.value)} placeholder="Ex. Votre proposition d’assurance Assurialis" />
          </div>
          <div className="form-field">
            <label htmlFor="qs-body">Message</label>
            <textarea id="qs-body" required rows={4} style={{ height: 'auto', padding: 12 }} value={quickBody} onChange={(e) => setQuickBody(e.target.value)} placeholder="Bonjour,&#10;&#10;Suite à notre échange..." />
          </div>
          <div>
            <button type="submit" className="button-primary" disabled={quickSending}>
              {quickSending ? <LoaderCircle size={15} className="campaign-spin" /> : <Send size={15} />}
              Envoyer maintenant
            </button>
          </div>
        </form>
      </section>

      {/* Server Environment SMTP Card */}
      <section className="card-surface settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">COMPTE SERVEUR PRINCIPAL (VERCEL)</span>
            <h2>Configuration serveur active</h2>
            <p>Les mots de passe serveur restent chiffrés et ne sont jamais affichés.</p>
          </div>
          <Server size={19} />
        </div>

        <div className="settings-env-grid">
          <EnvPill label="Fournisseur" value={env ? env.provider.toUpperCase() : '—'} ok={env?.provider === 'smtp'} />
          <EnvPill label="Serveur SMTP" value={env?.host ? `${env.host}:${env.port ?? ''}` : 'Non configuré'} ok={Boolean(env?.host)} />
          <EnvPill label="Expéditeur principal" value={env?.fromEmail || 'Non configuré'} ok={Boolean(env?.fromEmail)} />
          <EnvPill label="Mot de passe SMTP" value={env?.passwordSet ? 'Configuré · protégé' : 'Manquant'} ok={Boolean(env?.passwordSet)} />
          <EnvPill label="APP_URL HTTPS" value={env?.appUrlReady ? 'Configuré' : 'À définir'} ok={Boolean(env?.appUrlReady)} />
          <EnvPill label="Mode d’envoi" value={env?.qstashConfigured ? 'QStash actif' : 'Direct immédiat'} ok optional />
          <EnvPill label="Webhook rebonds" value={env?.webhookConfigured ? 'Protégé · Actif' : 'À configurer'} ok={Boolean(env?.webhookConfigured)} optional />
          <EnvPill label="Stockage imports" value={env?.storageMode === 'vercel-blob' ? 'Vercel Blob prêt' : 'SQL chiffré prêt'} ok={Boolean(env?.blobConfigured)} optional />
        </div>

        {env?.smtpReady && (
          <div className="settings-env-test">
            <div className="settings-env-test-input">
              <label htmlFor="env-test-to">Tester l’envoi réel depuis <strong>{env.fromEmail}</strong></label>
              <input
                id="env-test-to"
                type="email"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="destinataire@exemple.fr"
              />
            </div>
            <button type="button" className="button-secondary" onClick={() => void testEnvSmtp()} disabled={testingEnv}>
              {testingEnv ? <LoaderCircle size={14} className="campaign-spin" /> : <Send size={14} />} Tester le compte serveur
            </button>
          </div>
        )}
      </section>


      {/* Real-Time Webhook & Storage Diagnostics */}
      <section className="card-surface settings-card diag-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow text-teal">TEMPS RÉEL · BASE LIVE</span>
            <h2>Webhook rebonds &amp; Stockage imports</h2>
            <p>
              Données réelles lues directement en base PostgreSQL (rafraîchissement auto toutes les 15 s)
              {diagnostics?.checkedAt ? " · Mis à jour à " + new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium" }).format(new Date(diagnostics.checkedAt)) : ""}
            </p>
          </div>
          <button type="button" className="button-secondary diag-refresh-btn" onClick={() => void loadDiagnostics()} disabled={diagLoading}>
            {diagLoading ? <LoaderCircle size={14} className="campaign-spin" /> : <Activity size={14} />}
            Actualiser
          </button>
        </div>

        <div className="diag-grid">
          <div className="diag-panel">
            <div className="diag-panel-head">
              <div>
                <strong>Webhook rebonds (HMAC-SHA256)</strong>
                <small>Réception des événements livrés, rebonds et plaintes en direct</small>
              </div>
              <span className={diagnostics?.webhook.configured ? "diag-badge diag-badge-ok" : "diag-badge diag-badge-warn"}>
                {diagnostics?.webhook.configured ? "Actif · Protégé" : "Non configuré"}
              </span>
            </div>

            <div className="diag-endpoint">
              <code>{diagnostics?.webhook.endpointUrl || "https://assurialis-mail.vercel.app/api/webhooks/mail"}</code>
              <button
                type="button"
                className="diag-copy-btn"
                onClick={() => {
                  const url = diagnostics?.webhook.endpointUrl || "https://assurialis-mail.vercel.app/api/webhooks/mail";
                  void navigator.clipboard.writeText(url).then(() => toast.success("URL du webhook copiée."));
                }}
              >
                <Copy size={13} /> Copier
              </button>
            </div>

            <div className="diag-stats">
              <div><span>Total reçus</span><strong>{diagnostics ? diagnostics.webhook.totalEvents.toLocaleString("fr-FR") : "—"}</strong></div>
              <div><span>Livrés</span><strong>{diagnostics ? diagnostics.webhook.delivered.toLocaleString("fr-FR") : "—"}</strong></div>
              <div><span>Rebonds</span><strong>{diagnostics ? diagnostics.webhook.bounced.toLocaleString("fr-FR") : "—"}</strong></div>
              <div><span>Plaintes</span><strong>{diagnostics ? diagnostics.webhook.complained.toLocaleString("fr-FR") : "—"}</strong></div>
            </div>

            <div className="diag-meta">
              <span>Dernier événement : {diagnostics?.webhook.lastEventAt ? formatDate(diagnostics.webhook.lastEventAt) : "Aucun événement reçu"}</span>
              <span>Dernier contrôle HMAC : {diagnostics?.webhook.lastVerifiedAt ? formatDate(diagnostics.webhook.lastVerifiedAt) : "Jamais testé"}</span>
            </div>

            {diagnostics && diagnostics.webhook.recentEvents.length > 0 && (
              <div className="diag-events">
                {diagnostics.webhook.recentEvents.map((ev) => (
                  <div key={ev.id} className="diag-event-row">
                    <span className="diag-event-type">{ev.type}</span>
                    <span className="diag-event-email" title={ev.email}>{ev.email}</span>
                    <small>{formatDate(ev.occurredAt)}</small>
                  </div>
                ))}
              </div>
            )}

            <button type="button" className="button-secondary" onClick={() => void testWebhookSignature()} disabled={testingWebhook || !diagnostics?.webhook.configured}>
              {testingWebhook ? <LoaderCircle size={14} className="campaign-spin" /> : <ShieldCheck size={14} />}
              Tester la signature HMAC
            </button>
          </div>

          <div className="diag-panel">
            <div className="diag-panel-head">
              <div>
                <strong>Stockage imports chiffré (AES-256)</strong>
                <small>
                  {diagnostics?.storage.mode === "vercel-blob"
                    ? "Moteur actif : Vercel Blob"
                    : "Moteur actif : PostgreSQL Supabase chiffré (sans jeton externe)"}
                </small>
              </div>
              <span className="diag-badge diag-badge-ok">
                {diagnostics?.storage.mode === "vercel-blob" ? "Vercel Blob" : "SQL chiffré"}
              </span>
            </div>

            <div className="diag-stats">
              <div><span>Fichiers actifs</span><strong>{diagnostics ? diagnostics.storage.activeAssets.toLocaleString("fr-FR") : "—"}</strong></div>
              <div><span>Volume temp.</span><strong>{diagnostics ? Math.round((diagnostics.storage.blobPartBytes || diagnostics.storage.storedAssetBytes) / 1024).toLocaleString("fr-FR") + " Ko" : "—"}</strong></div>
              <div><span>Imports réussis</span><strong>{diagnostics ? diagnostics.storage.completedImportJobs.toLocaleString("fr-FR") : "—"}</strong></div>
              <div><span>En cours</span><strong>{diagnostics ? diagnostics.storage.activeImportJobs.toLocaleString("fr-FR") : "—"}</strong></div>
            </div>

            <div className="diag-meta">
              <span>Total imports : {diagnostics ? diagnostics.storage.totalImportJobs.toLocaleString("fr-FR") : "—"} · Échecs : {diagnostics ? diagnostics.storage.failedImportJobs.toLocaleString("fr-FR") : "—"}</span>
              <span>Dernier contrôle I/O : {diagnostics?.storage.lastVerifiedAt ? formatDate(diagnostics.storage.lastVerifiedAt) : "Jamais testé"}</span>
            </div>

            {diagnostics && diagnostics.storage.recentImports.length > 0 && (
              <div className="diag-events">
                {diagnostics.storage.recentImports.map((imp) => (
                  <div key={imp.id} className="diag-event-row">
                    <span className="diag-event-type">{imp.status}</span>
                    <span className="diag-event-email" title={imp.originalName}>{imp.originalName}</span>
                    <small>{imp.importedCount.toLocaleString("fr-FR")} / {imp.totalRows.toLocaleString("fr-FR")}</small>
                  </div>
                ))}
              </div>
            )}

            <button type="button" className="button-secondary" onClick={() => void testStorageRoundtrip()} disabled={testingStorage}>
              {testingStorage ? <LoaderCircle size={14} className="campaign-spin" /> : <Database size={14} />}
              Tester lecture / écriture
            </button>
          </div>
        </div>
      </section>

      {/* Performance & Cache Clear Card */}
      <section className="card-surface settings-card cache-card">
        <div className="cache-card-row">
          <div className="cache-card-info">
            <span className="eyebrow text-teal">PERFORMANCE &amp; CACHE</span>
            <h2>Vider le cache de l’application</h2>
            <p>Rafraîchit immédiatement le cache serveur Next.js (tableau de bord, contacts, campagnes, modèles, analyses) ainsi que le cache local de votre navigateur.</p>
            {lastCacheCleared && (
              <span className="cache-cleared-badge">
                <CheckCircle2 size={14} /> Cache vidé à {lastCacheCleared}
              </span>
            )}
          </div>
          <button
            type="button"
            className="button-secondary cache-clear-btn"
            onClick={() => void clearAppCache()}
            disabled={clearingCache}
          >
            {clearingCache ? <LoaderCircle size={15} className="campaign-spin" /> : <RefreshCw size={15} />}
            {clearingCache ? 'Nettoyage en cours…' : 'Vider le cache'}
          </button>
        </div>
      </section>

      {/* Spacious Two-Column Studio Modal: Add / Edit Email Account */}
      {modalOpen && (
        <div className="dialog-backdrop smtp-backdrop" role="dialog" aria-modal="true" aria-label={editingId ? 'Modifier le compte SMTP' : 'Ajouter un compte SMTP'} onClick={() => setModalOpen(false)}>
          <motion.div
            className="dialog-card smtp-modal-pro"
            initial={{ opacity: 0, y: 14, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="smtp-modal-header">
              <div className="smtp-modal-title-wrap">
                <span className="smtp-modal-badge" style={{ background: activeMeta.bg, color: activeMeta.color }}>
                  {activeMeta.short}
                </span>
                <div>
                  <span className="eyebrow text-teal">{editingId ? 'MODIFIER L’EXPÉDITEUR' : 'NOUVEL EXPÉDITEUR'}</span>
                  <h2>{editingId ? 'Modifier l’e-mail & mot de passe' : 'Connecter une adresse d’envoi'}</h2>
                  <p className="smtp-modal-subtitle">
                    Configurez une boîte mail ou un relais haut volume chiffré en AES-256-GCM. Démarre en <strong>Inactif</strong> jusqu’à vérification SMTP en temps réel.
                  </p>
                </div>
              </div>
              <div className="smtp-header-right">
                <span className={`smtp-header-status is-${verifyState.status}`}>
                  <i />
                  {verifyState.status === 'checking'
                    ? 'Vérification…'
                    : verifyState.status === 'ok'
                      ? 'Vérifié · Prêt'
                      : verifyState.status === 'error'
                        ? 'Inactif · Erreur'
                        : 'Inactif'}
                </span>
                <button type="button" className="smtp-close-btn" onClick={() => setModalOpen(false)} aria-label="Fermer">
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="smtp-progress-rail" aria-hidden="true">
              <span className="smtp-rail-step is-done">
                <b>1</b> Choisir le fournisseur
              </span>
              <span className="smtp-rail-sep" />
              <span className={`smtp-rail-step ${form.fromEmail && (editingId || form.password) ? 'is-done' : 'is-active'}`}>
                <b>2</b> Renseigner les accès
              </span>
              <span className="smtp-rail-sep" />
              <span className={`smtp-rail-step ${verifyState.status === 'ok' ? 'is-done' : ''}`}>
                <b>3</b> Vérifier &amp; activer
              </span>
            </div>

            <form onSubmit={(e) => void saveAccount(e, 'activate')} className="smtp-modal-form">
              <div className="smtp-studio-grid">
                {/* Left Column: Provider Selector + Step-by-Step Guide */}
                <div className="smtp-studio-col smtp-col-providers">
                  <div className="smtp-section-card smtp-providers-card">
                    <div className="smtp-section-head-row">
                      <div className="smtp-step-label">
                        <span className="smtp-step-num">1</span>
                        <span>Choisissez votre fournisseur</span>
                      </div>
                      <span className="smtp-count-chip">{data?.presets?.length ?? 0} disponibles</span>
                    </div>

                    <div className="smtp-filter-toolbar">
                      <div className="smtp-filter-tabs" role="tablist" aria-label="Filtrer les fournisseurs">
                        <button type="button" role="tab" aria-selected={providerFilter === 'all'} className={`smtp-filter-tab ${providerFilter === 'all' ? 'is-active' : ''}`} onClick={() => setProviderFilter('all')}>
                          Tous ({data?.presets?.length ?? 0})
                        </button>
                        <button type="button" role="tab" aria-selected={providerFilter === 'volume'} className={`smtp-filter-tab ${providerFilter === 'volume' ? 'is-active' : ''}`} onClick={() => setProviderFilter('volume')}>
                          Haut volume 50k+/j ({(data?.presets ?? []).filter((p) => p.category === 'volume').length})
                        </button>
                        <button type="button" role="tab" aria-selected={providerFilter === 'free'} className={`smtp-filter-tab ${providerFilter === 'free' ? 'is-active' : ''}`} onClick={() => setProviderFilter('free')}>
                          Gratuits / Boîtes ({(data?.presets ?? []).filter((p) => p.category === 'free').length})
                        </button>
                      </div>
                      <input
                        type="search"
                        className="smtp-provider-search"
                        value={providerQuery}
                        onChange={(e) => setProviderQuery(e.target.value)}
                        placeholder="Rechercher (Amazon, Gmail, Mailjet, VPS…)"
                        aria-label="Rechercher un fournisseur SMTP"
                      />
                    </div>

                    <div className="provider-cards-grid provider-cards-scroll">
                      {(data?.presets ?? [])
                        .filter((p) => {
                          const matchesTab = providerFilter === 'all' || p.category === providerFilter || p.key === 'custom' || p.key === form.providerPreset;
                          const q = providerQuery.trim().toLowerCase();
                          const matchesQuery = !q || p.label.toLowerCase().includes(q) || p.host.toLowerCase().includes(q) || p.key.toLowerCase().includes(q) || (p.badge ?? '').toLowerCase().includes(q);
                          return matchesTab && matchesQuery;
                        })
                        .map((preset) => {
                          const meta = PROVIDER_META[preset.key] ?? PROVIDER_META.custom;
                          const active = form.providerPreset === preset.key;
                          return (
                            <button
                              key={preset.key}
                              type="button"
                              className={`provider-card ${active ? 'is-selected' : ''}`}
                              onClick={() => applyPreset(preset.key)}
                            >
                              <div className="provider-card-top">
                                <span className="provider-card-icon" style={{ background: meta.bg, color: meta.color }}>
                                  {meta.short}
                                </span>
                                {active && (
                                  <span className="provider-card-check" aria-hidden="true">
                                    <Check size={12} />
                                  </span>
                                )}
                              </div>
                              <span className="provider-card-text">
                                <strong>{preset.label.split('(')[0]?.trim()}</strong>
                                <small>{preset.dailyLimit.toLocaleString('fr-FR')} e-mails/j</small>
                                {preset.badge && (
                                  <span className={`provider-card-badge ${preset.category === 'volume' ? 'is-volume' : ''}`}>
                                    {preset.badge}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {activePreset && (
                    <div className="smtp-guide-box">
                      <div className="smtp-guide-head">
                        <KeyRound size={17} />
                        <div>
                          <span className="smtp-guide-eyebrow">GUIDE RAPIDE · {activePreset.label.split('(')[0]?.trim().toUpperCase()}</span>
                          <strong>{activePreset.note}</strong>
                        </div>
                      </div>
                      {activeMeta.steps && (
                        <ol className="smtp-guide-steps">
                          {activeMeta.steps.map((s) => <li key={s}>{s}</li>)}
                        </ol>
                      )}
                      {activeMeta.helpUrl && (
                        <a href={activeMeta.helpUrl} target="_blank" rel="noreferrer" className="smtp-guide-link">
                          {activeMeta.helpLabel} <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {/* Right Column: Account Credentials + Advanced + Toggles (sticky on desktop) */}
                <div className="smtp-studio-col smtp-col-credentials">
                  <div className="smtp-section-card">
                    <div className="smtp-step-label">
                      <span className="smtp-step-num">2</span>
                      <span>Accès réel du fournisseur &amp; vérification</span>
                    </div>

                    {/* Live Real-Time Verification Status Banner */}
                    <div className={`smtp-live-status is-${verifyState.status}`}>
                      {verifyState.status === 'checking' ? (
                        <>
                          <LoaderCircle size={15} className="campaign-spin" />
                          <span>{form.providerPreset === 'twilio_email' ? 'Vérification des identifiants Twilio Email…' : <>Vérification SMTP en temps réel vers <code>{form.host || 'serveur'}:{form.port}</code>…</>}</span>
                        </>
                      ) : verifyState.status === 'ok' ? (
                        <>
                          <CheckCircle2 size={15} />
                          <span>{verifyState.message || 'Connexion vérifiée — prêt à activer.'}</span>
                        </>
                      ) : verifyState.status === 'error' ? (
                        <>
                          <XCircle size={15} />
                          <span><strong>Inactif — accès refusé :</strong> {verifyState.message}</span>
                        </>
                      ) : (
                        <>
                          <Activity size={15} />
                          <span><strong>Statut initial : Inactif.</strong> Saisissez vos vrais accès puis cliquez sur « Démarrer &amp; Activer » (test SMTP en temps réel).</span>
                        </>
                      )}
                    </div>

                    <div className="settings-form-grid smtp-fields-spaced">
                      <div className="form-field smtp-field-full">
                        <label htmlFor="smtp-from-email">Adresse e-mail d’envoi *</label>
                        <input
                          id="smtp-from-email"
                          type="email"
                          required
                          value={form.fromEmail}
                          onChange={(e) => {
                            const val = e.target.value;
                            setVerifyState({ status: 'idle' });
                            setForm((curr) => ({
                              ...curr,
                              fromEmail: val,
                              username: (activePreset?.mirrorFromEmail || isSimpleProvider(curr.providerPreset))
                                ? val.trim().toLowerCase()
                                : curr.username,
                            }));
                          }}
                          placeholder={form.providerPreset === 'twilio_email' && form.username ? `${form.username}@twilio.email` : 'contact@votre-domaine.fr'}
                        />
                        {form.providerPreset === 'twilio_email' && <small className="smtp-field-hint">Pour utiliser l’expéditeur d’essai Twilio, saisissez exactement <code>{form.username ? `${form.username}@twilio.email` : 'AccountSID@twilio.email'}</code>. Pour votre propre domaine, vérifiez l’expéditeur dans Twilio.</small>}
                      </div>

                      {/* Show Host directly for custom/self-hosted relays */}
                      {!activePreset?.host && (
                        <div className="form-field smtp-field-full">
                          <label htmlFor="smtp-host-main">Serveur SMTP (hôte) *</label>
                          <input
                            id="smtp-host-main"
                            required
                            value={form.host}
                            onChange={(e) => {
                              setVerifyState({ status: 'idle' });
                              setForm({ ...form, host: e.target.value });
                            }}
                            placeholder="Ex. mail.votre-domaine.fr"
                          />
                        </div>
                      )}

                      {/* Show Username directly for every relay where login != sender email */}
                      {!activePreset?.mirrorFromEmail && (
                        <div className="form-field smtp-field-full">
                          <label htmlFor="smtp-username-main">
                            {activePreset?.usernameLabel || 'Identifiant SMTP (login) *'}
                          </label>
                          <input
                            id="smtp-username-main"
                            required
                            value={form.username}
                            onChange={(e) => {
                              setVerifyState({ status: 'idle' });
                              setForm({ ...form, username: e.target.value });
                            }}
                            placeholder={activePreset?.usernamePlaceholder || activePreset?.defaultUsername || 'Identifiant SMTP'}
                          />
                          {activePreset?.lockUsername && activePreset.defaultUsername && (
                            <small className="smtp-field-hint">
                              Prérempli avec l’identifiant obligatoire <code>{activePreset.defaultUsername}</code>.
                            </small>
                          )}
                        </div>
                      )}

                      <div className="form-field smtp-field-full">
                        <label htmlFor="smtp-password">
                          {editingId
                            ? 'Nouveau mot de passe / clé SMTP (vide = conserver l’existant)'
                            : (activePreset?.passwordLabel || 'Mot de passe d’application / clé SMTP *')}
                        </label>
                        <div className="pw-input-wrap">
                          <input
                            id="smtp-password"
                            type={showSmtpPw ? 'text' : 'password'}
                            required={!editingId}
                            autoComplete="new-password"
                            value={form.password}
                            onChange={(e) => {
                              setVerifyState({ status: 'idle' });
                              setForm({ ...form, password: e.target.value });
                            }}
                            placeholder={editingId ? '•••••••••••• (inchangé)' : (activePreset?.passwordPlaceholder || 'xxxx xxxx xxxx xxxx')}
                          />
                          <button type="button" className="pw-eye-btn" onClick={() => setShowSmtpPw((v) => !v)} aria-label="Afficher ou masquer">
                            {showSmtpPw ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                        {form.providerPreset === 'postmark' && form.username && !form.password && (
                          <button
                            type="button"
                            className="smtp-inline-helper-btn"
                            onClick={() => {
                              setVerifyState({ status: 'idle' });
                              setForm((curr) => ({ ...curr, password: curr.username }));
                            }}
                          >
                            Copier le Server Token comme mot de passe
                          </button>
                        )}
                      </div>

                      <div className="form-field">
                        <label htmlFor="smtp-from-name">Nom affiché chez le client *</label>
                        <input id="smtp-from-name" required maxLength={120} value={form.fromName} onChange={(e) => setForm({ ...form, fromName: e.target.value })} placeholder="Assurialis" />
                      </div>
                      <div className="form-field">
                        <label htmlFor="smtp-label">Nom interne du compte *</label>
                        <input id="smtp-label" required maxLength={100} value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="Ex. Amazon SES 50k/j" />
                      </div>

                      <div className="form-field smtp-field-full smtp-realtime-test-row">
                        <div className="smtp-endpoint-chip">
                          <Server size={13} />
                          <span>{form.host || 'hôte non défini'}:{form.port} ({Number(form.port) === 465 ? 'SSL/TLS' : 'STARTTLS'})</span>
                        </div>
                        <button
                          type="button"
                          className="button-secondary smtp-verify-inline-btn"
                          onClick={() => void verifyLiveInModal()}
                          disabled={verifyState.status === 'checking' || saving}
                        >
                          {verifyState.status === 'checking' ? <LoaderCircle size={14} className="campaign-spin" /> : <Activity size={14} />}
                          Tester la connexion (temps réel)
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Collapsible Advanced Section */}
                  <div className="smtp-advanced-wrap">
                    <button type="button" className="smtp-advanced-toggle" onClick={() => setShowAdvanced((v) => !v)}>
                      <span>Options avancées (serveur SMTP, port, login, limite quotidienne)</span>
                      {showAdvanced ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                    {showAdvanced && (
                      <div className="settings-form-grid smtp-advanced-grid">
                        {activePreset?.host && (
                          <div className="form-field">
                            <label htmlFor="smtp-host">Serveur SMTP (hôte)</label>
                            <input
                              id="smtp-host"
                              required
                              value={form.host}
                              onChange={(e) => {
                                setVerifyState({ status: 'idle' });
                                setForm({ ...form, host: e.target.value });
                              }}
                              placeholder="smtp.gmail.com"
                            />
                          </div>
                        )}
                        <div className="form-field">
                          <label htmlFor="smtp-port">Port SMTP</label>
                          <select
                            id="smtp-port"
                            value={form.port}
                            onChange={(e) => {
                              setVerifyState({ status: 'idle' });
                              setForm({ ...form, port: Number(e.target.value) });
                            }}
                          >
                            <option value={465}>465 (SSL / TLS — Gmail, Yahoo, OVH, Resend)</option>
                            <option value={587}>587 (STARTTLS — SES, Mailjet, Mailgun)</option>
                            <option value={2525}>2525 (Alternative STARTTLS — Elastic, Mailgun)</option>
                            <option value={25}>25 (Relais VPS direct)</option>
                            <option value={443}>443 (Twilio Comms Email API · HTTPS)</option>
                          </select>
                        </div>
                        {activePreset?.mirrorFromEmail && (
                          <div className="form-field">
                            <label htmlFor="smtp-username">Identifiant SMTP (login)</label>
                            <input
                              id="smtp-username"
                              required
                              value={form.username}
                              onChange={(e) => {
                                setVerifyState({ status: 'idle' });
                                setForm({ ...form, username: e.target.value });
                              }}
                              placeholder="exemple@domaine.com"
                            />
                          </div>
                        )}
                        <div className="form-field">
                          <label htmlFor="smtp-reply-to">E-mail de réponse (optionnel)</label>
                          <input id="smtp-reply-to" type="email" value={form.replyTo} onChange={(e) => setForm({ ...form, replyTo: e.target.value })} placeholder="Même adresse si vide" />
                        </div>
                        <div className="form-field">
                          <label htmlFor="smtp-limit">Limite quotidienne d’envoi</label>
                          <input id="smtp-limit" type="number" min={1} max={500000} required value={form.dailyLimit} onChange={(e) => setForm({ ...form, dailyLimit: Number(e.target.value) })} />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Clean Default Toggle + Verification Rule */}
                  <div className="smtp-toggles-row">
                    <div className="smtp-rule-pill">
                      <ShieldCheck size={14} />
                      <span>Démarre en <strong>Inactif</strong> · passe en <strong>Actif</strong> uniquement si l’accès SMTP répond.</span>
                    </div>
                    <label className="smtp-toggle-pill">
                      <input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} />
                      <span>Définir comme compte par défaut</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="smtp-modal-footer">
                <span className="smtp-footer-secure"><ShieldCheck size={14} /> Mot de passe chiffré AES-256-GCM en base PostgreSQL</span>
                <div className="smtp-footer-btns">
                  <button type="button" className="button-secondary" onClick={() => setModalOpen(false)} disabled={saving}>Annuler</button>
                  <button
                    type="button"
                    className="button-secondary"
                    disabled={saving}
                    onClick={(e) => {
                      const formEl = e.currentTarget.form;
                      if (formEl && !formEl.reportValidity()) return;
                      void saveAccount({ preventDefault() {} } as FormEvent<HTMLFormElement>, 'draft');
                    }}
                  >
                    {saving && savingMode === 'draft' ? <LoaderCircle size={15} className="campaign-spin" /> : <Lock size={14} />}
                    Enregistrer (Inactif)
                  </button>
                  <button type="submit" className="button-primary" disabled={saving}>
                    {saving && savingMode === 'activate' ? <LoaderCircle size={15} className="campaign-spin" /> : <Play size={14} />}
                    {editingId ? 'Vérifier & Démarrer' : 'Démarrer & Activer'}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </motion.div>
  );
}

function EnvPill({ label, value, ok, optional }: { label: string; value: string; ok?: boolean; optional?: boolean }) {
  const cls = ok ? 'env-ok' : optional ? 'env-opt' : 'env-miss';
  return (
    <div className={`env-pill ${cls}`}>
      <div className="env-pill-top">
        <span>{label}</span>
        {ok ? <CheckCircle2 size={14} /> : optional ? <AlertTriangle size={14} /> : <AlertTriangle size={14} />}
      </div>
      <strong title={value}>{value}</strong>
    </div>
  );
}
