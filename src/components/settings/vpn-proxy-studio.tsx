'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  Play,
  RotateCcw,
  Route,
  Save,
  Search,
  Server,
  Shield,
  ShieldCheck,
  ShieldOff,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { SafeSmtpAccount } from '@/lib/email/smtp-accounts';
import {
  DEFAULT_BYPASS_DOMAINS,
  getPresetByKey,
  normalizeDomainList,
  shouldUseVpnForAccount,
  TRUSTED_PROVIDER_GROUPS,
  VPN_PROVIDER_PRESETS,
  type SafeVpnConfig,
  type VpnDocCategory,
  type VpnMode,
  type VpnPresetKey,
  type VpnProviderPreset,
  type VpnRoutingPolicy,
} from '@/lib/network/vpn-catalog';

type VpnApiResponse = {
  config: SafeVpnConfig;
  presets: VpnProviderPreset[];
  defaultBypassDomains: string[];
  error?: string;
};

type VerifyState = {
  status: 'idle' | 'checking' | 'ok' | 'error';
  message?: string;
  warning?: string | null;
  exitIp?: string | null;
  latencyMs?: number | null;
  smtpCompatible?: boolean;
};

type Props = {
  accounts: SafeSmtpAccount[];
  onVpnChanged?: () => void;
};

export function VpnProxyStudio({ accounts, onVpnChanged }: Props) {
  const [config, setConfig] = useState<SafeVpnConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [verifyState, setVerifyState] = useState<VerifyState>({ status: 'idle' });

  // Form state
  const [providerPreset, setProviderPreset] = useState<VpnPresetKey>('custom_socks5');
  const [mode, setMode] = useState<VpnMode>('socks5');
  const [apiEndpoint, setApiEndpoint] = useState('');
  const [apiToken, setApiToken] = useState('');
  const [proxyHost, setProxyHost] = useState('');
  const [proxyPort, setProxyPort] = useState('1080');
  const [proxyUsername, setProxyUsername] = useState('');
  const [proxyPassword, setProxyPassword] = useState('');
  const [routingPolicy, setRoutingPolicy] = useState<VpnRoutingPolicy>('other_only');
  const [bypassDomains, setBypassDomains] = useState<string[]>(DEFAULT_BYPASS_DOMAINS);
  const [customDomainInput, setCustomDomainInput] = useState('');

  // Documentation Modal state
  const [docOpen, setDocOpen] = useState(false);
  const [docFilter, setDocFilter] = useState<'all' | VpnDocCategory>('all');
  const [docQuery, setDocQuery] = useState('');

  const activePreset = useMemo(() => getPresetByKey(providerPreset) ?? VPN_PROVIDER_PRESETS[0], [providerPreset]);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/settings/vpn', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as VpnApiResponse;
      if (!res.ok) throw new Error(data.error || 'Chargement VPN impossible.');
      const c = data.config;
      setConfig(c);
      setProviderPreset((c.providerPreset as VpnPresetKey) || 'custom_socks5');
      setMode((c.mode as VpnMode) || 'socks5');
      setApiEndpoint(c.apiEndpoint ?? '');
      setProxyHost(c.proxyHost ?? '');
      setProxyPort(c.proxyPort ? String(c.proxyPort) : '1080');
      setProxyUsername(c.proxyUsername ?? '');
      setRoutingPolicy((c.routingPolicy as VpnRoutingPolicy) || 'other_only');
      setBypassDomains(c.bypassDomains?.length ? c.bypassDomains : DEFAULT_BYPASS_DOMAINS);
      setApiToken('');
      setProxyPassword('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur lors du chargement VPN / Proxy.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  useEffect(() => {
    if (!docOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDocOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [docOpen]);

  function applyPreset(preset: VpnProviderPreset) {
    setProviderPreset(preset.key);
    setMode(preset.defaultMode);
    if (preset.defaultApiEndpoint) setApiEndpoint(preset.defaultApiEndpoint);
    else if (preset.defaultMode === 'api_token') setApiEndpoint('');
    if (preset.defaultPort) setProxyPort(String(preset.defaultPort));
    if (preset.defaultHost) setProxyHost(preset.defaultHost);
    setVerifyState({ status: 'idle' });
    setDocOpen(false);
    toast.success(`Modèle chargé : ${preset.name}`, {
      description:
        preset.smtpPortsStatus === 'blocked_all_smtp'
          ? 'Note : ce fournisseur bloque les ports SMTP (25/465/587) — IP/HTTP uniquement.'
          : preset.serverlessReady
            ? 'Renseignez vos identifiants ou votre token API puis cliquez « Vérifier & Activer ».'
            : 'VPN desktop / WireGuard — nécessite un relais VPS pour Vercel serverless.',
    });
  }

  function toggleGroupDomains(domains: string[]) {
    setBypassDomains((curr) => {
      const allPresent = domains.every((d) => curr.includes(d));
      if (allPresent) return curr.filter((d) => !domains.includes(d));
      return normalizeDomainList([...curr, ...domains]);
    });
  }

  function addCustomBypassDomain() {
    const clean = customDomainInput
      .split(/[,;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!clean.length) return;
    setBypassDomains((curr) => normalizeDomainList([...curr, ...clean]));
    setCustomDomainInput('');
  }

  function removeBypassDomain(domain: string) {
    setBypassDomains((curr) => curr.filter((d) => d !== domain));
  }

  async function verifyLive() {
    setVerifyState({ status: 'checking' });
    try {
      const res = await fetch('/api/settings/vpn/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerPreset,
          mode,
          apiEndpoint,
          apiToken,
          proxyHost,
          proxyPort: proxyPort ? Number(proxyPort) : null,
          proxyUsername,
          proxyPassword,
          useSavedSecrets: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        warning?: string | null;
        exitIp?: string | null;
        latencyMs?: number | null;
        smtpCompatible?: boolean;
        detectedHost?: string | null;
        detectedPort?: number | null;
      };
      if (!res.ok || !data.ok) {
        const msg = data.error || 'Échec de la vérification VPN / Proxy.';
        setVerifyState({ status: 'error', message: msg });
        toast.error(msg);
        return;
      }
      if (data.detectedHost && mode === 'api_token') setProxyHost(data.detectedHost);
      if (data.detectedPort && mode === 'api_token') setProxyPort(String(data.detectedPort));
      setVerifyState({
        status: 'ok',
        message: data.message || 'Connexion vérifiée.',
        warning: data.warning ?? null,
        exitIp: data.exitIp ?? null,
        latencyMs: data.latencyMs ?? null,
        smtpCompatible: data.smtpCompatible,
      });
      toast.success('VPN / Proxy vérifié en temps réel', { description: data.message });
    } catch {
      setVerifyState({ status: 'error', message: 'Erreur réseau lors du test VPN / Proxy.' });
    }
  }

  async function saveConfig(verifyAndActivate: boolean, e?: FormEvent) {
    if (e) e.preventDefault();
    setSaving(true);
    if (verifyAndActivate) setVerifyState({ status: 'checking' });
    try {
      const res = await fetch('/api/settings/vpn', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerPreset,
          mode,
          apiEndpoint,
          apiToken,
          proxyHost,
          proxyPort: proxyPort ? Number(proxyPort) : null,
          proxyUsername,
          proxyPassword,
          routingPolicy,
          bypassDomains,
          verifyAndActivate,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        warning?: string | null;
        config?: SafeVpnConfig;
      };
      if (!res.ok || !data.ok) {
        const errMsg = data.error || 'Enregistrement impossible.';
        if (verifyAndActivate) setVerifyState({ status: 'error', message: errMsg });
        toast.error(errMsg);
        return;
      }
      if (data.config) {
        setConfig(data.config);
        setProxyHost(data.config.proxyHost ?? '');
        setProxyPort(data.config.proxyPort ? String(data.config.proxyPort) : proxyPort);
        setProxyUsername(data.config.proxyUsername ?? proxyUsername);
      }
      setApiToken('');
      setProxyPassword('');
      if (verifyAndActivate) {
        setVerifyState({
          status: 'ok',
          message: data.message || 'VPN / Proxy actif.',
          warning: data.warning ?? null,
          exitIp: data.config?.lastExitIp ?? null,
          latencyMs: data.config?.lastLatencyMs ?? null,
        });
      }
      toast.success(data.message || 'Configuration VPN enregistrée.');
      onVpnChanged?.();
    } finally {
      setSaving(false);
    }
  }

  async function toggleEnabled(nextEnabled: boolean) {
    setToggling(true);
    try {
      const res = await fetch('/api/settings/vpn', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        config?: SafeVpnConfig;
      };
      if (data.config) setConfig(data.config);
      if (!res.ok || !data.ok) {
        toast.error(data.error || 'Changement d’état impossible.');
        return;
      }
      toast.success(data.message || (nextEnabled ? 'VPN activé.' : 'VPN désactivé.'));
      onVpnChanged?.();
    } finally {
      setToggling(false);
    }
  }

  const routingPreview = useMemo(() => {
    const simulatedConfig = {
      enabled: Boolean(config?.enabled),
      routingPolicy,
      bypassDomains,
    };
    return accounts.map((acc) => ({
      acc,
      decision: shouldUseVpnForAccount(simulatedConfig, {
        fromEmail: acc.fromEmail,
        host: acc.host,
        providerPreset: acc.providerPreset,
        vpnMode: acc.vpnMode,
      }),
    }));
  }, [accounts, config?.enabled, routingPolicy, bypassDomains]);

  const filteredDocs = useMemo(() => {
    const q = docQuery.trim().toLowerCase();
    return VPN_PROVIDER_PRESETS.filter((p) => {
      if (docFilter !== 'all' && !p.categories.includes(docFilter)) return false;
      if (!q) return true;
      return `${p.name} ${p.badge} ${p.freeQuota} ${p.paidPrice} ${p.summary} ${p.protocols}`
        .toLowerCase()
        .includes(q);
    });
  }, [docFilter, docQuery]);

  const isActive = Boolean(config?.enabled);

  return (
    <div className="vpn-studio-panel">
      {/* Studio Top Bar */}
      <div className="vpn-studio-head">
        <div className="vpn-studio-title">
          <span className="eyebrow text-teal">
            <Shield size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
            VPN / PROXY API &amp; ROUTAGE CONDITIONNEL
          </span>
          <h3>Tunnel API par jeton — Gmail exclu, autres e-mails protégés</h3>
          <p>
            Connectez une <strong>clé API / Token</strong> ou un <strong>proxy SOCKS5 / HTTP dédié</strong> (chiffré en AES-256-GCM) et activez/désactivez le tunnel en 1 clic. Les boîtes <strong>Gmail, Outlook, Yahoo et iCloud</strong> restent en connexion directe pour éviter tout blocage de sécurité.
          </p>
        </div>
        <div className="vpn-studio-head-actions">
          <span className={`vpn-state-pill ${isActive ? 'is-on' : config?.lastTestError ? 'is-err' : 'is-off'}`}>
            <i />
            {isActive
              ? `Actif${config?.lastExitIp ? ` · ${config.lastExitIp}` : ''}`
              : config?.lastTestError
                ? 'Inactif · Erreur'
                : 'Inactif'}
          </span>
          {config && (config.hasApiToken || config.proxyHost) && (
            <button
              type="button"
              className={isActive ? 'button-secondary smtp-stop-btn' : 'button-primary smtp-start-btn'}
              onClick={() => void toggleEnabled(!isActive)}
              disabled={toggling || saving}
            >
              {toggling ? (
                <LoaderCircle size={14} className="campaign-spin" />
              ) : isActive ? (
                <Square size={13} />
              ) : (
                <Play size={13} />
              )}
              {isActive ? 'Arrêter le VPN' : 'Démarrer le VPN'}
            </button>
          )}
          <button type="button" className="button-secondary vpn-doc-trigger" onClick={() => setDocOpen(true)}>
            <BookOpen size={15} /> Guide Gratuit &amp; Payant
          </button>
        </div>
      </div>

      {loading ? (
        <div className="vpn-loading">
          <LoaderCircle size={16} className="campaign-spin" /> Chargement de la configuration VPN / Proxy…
        </div>
      ) : (
        <form className="vpn-studio-grid" onSubmit={(e) => void saveConfig(false, e)}>
          {/* LEFT: API Token / Proxy Connection */}
          <div className="vpn-col-card">
            <div className="vpn-col-head">
              <div>
                <strong>1. Connexion API / Token ou Proxy</strong>
                <small>Secrets chiffrés AES-256-GCM dans Supabase · Jamais exposés en clair</small>
              </div>
              <span className="vpn-preset-chip" style={{ background: activePreset.bg, color: activePreset.color }}>
                {activePreset.short} · {activePreset.badge}
              </span>
            </div>

            <div className="vpn-mode-tabs" role="tablist" aria-label="Mode de connexion VPN">
              {(
                [
                  { id: 'api_token', label: 'Clé API / Token' },
                  { id: 'socks5', label: 'SOCKS5 Proxy' },
                  { id: 'http', label: 'HTTP CONNECT' },
                  { id: 'https', label: 'HTTPS Proxy' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === tab.id}
                  className={`vpn-mode-tab ${mode === tab.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setMode(tab.id);
                    setVerifyState({ status: 'idle' });
                  }}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="form-field">
              <label htmlFor="vpn-preset">Fournisseur / Modèle (ou choisir dans le guide)</label>
              <select
                id="vpn-preset"
                value={providerPreset}
                onChange={(e) => {
                  const found = getPresetByKey(e.target.value);
                  if (found) applyPreset(found);
                }}
              >
                {VPN_PROVIDER_PRESETS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name} — {p.badge}
                  </option>
                ))}
              </select>
            </div>

            {activePreset.smtpPortsStatus === 'blocked_all_smtp' && (
              <div className="vpn-smtp-warning">
                <AlertTriangle size={15} />
                <div>
                  <strong>Ports SMTP bloqués chez {activePreset.name} :</strong> {activePreset.smtpPortsLabel}. La clé API est vérifiable en direct pour contrôler votre IP de sortie, mais pour <strong>envoyer des e-mails SMTP</strong> via tunnel utilisez un <strong>VPS SOCKS5 / HTTP dédié</strong>.
                </div>
              </div>
            )}

            {mode === 'api_token' ? (
              <>
                <div className="form-field">
                  <label htmlFor="vpn-api-endpoint">URL de l’endpoint API (HTTPS obligatoire)</label>
                  <input
                    id="vpn-api-endpoint"
                    type="url"
                    value={apiEndpoint}
                    onChange={(e) => {
                      setApiEndpoint(e.target.value);
                      setVerifyState({ status: 'idle' });
                    }}
                    placeholder={
                      activePreset.defaultApiEndpoint ||
                      'https://api.votre-passerelle-vpn.com/v1/proxy'
                    }
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="vpn-api-token">
                    <KeyRound size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                    {activePreset.apiTokenLabel}
                    {config?.hasApiToken && (
                      <span className="vpn-saved-tag">Enregistré ({config.apiTokenPreview || 'chiffré'})</span>
                    )}
                  </label>
                  <div className="pw-input-wrap">
                    <input
                      id="vpn-api-token"
                      type={showSecret ? 'text' : 'password'}
                      autoComplete="off"
                      value={apiToken}
                      onChange={(e) => {
                        setApiToken(e.target.value);
                        setVerifyState({ status: 'idle' });
                      }}
                      placeholder={
                        config?.hasApiToken
                          ? 'Laisser vide pour conserver le token actuel'
                          : activePreset.apiTokenPlaceholder
                      }
                    />
                    <button
                      type="button"
                      className="pw-eye-btn"
                      onClick={() => setShowSecret((v) => !v)}
                      aria-label="Afficher ou masquer le token"
                    >
                      {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="vpn-proxy-fields">
                <div className="form-field vpn-span-2">
                  <label htmlFor="vpn-proxy-host">Hôte ou IPv4 publique du proxy *</label>
                  <input
                    id="vpn-proxy-host"
                    value={proxyHost}
                    onChange={(e) => {
                      setProxyHost(e.target.value);
                      setVerifyState({ status: 'idle' });
                    }}
                    placeholder="Ex. proxy.mon-vps.fr ou 51.xx.xx.xx"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="vpn-proxy-port">Port *</label>
                  <input
                    id="vpn-proxy-port"
                    type="number"
                    min={1}
                    max={65535}
                    value={proxyPort}
                    onChange={(e) => {
                      setProxyPort(e.target.value);
                      setVerifyState({ status: 'idle' });
                    }}
                    placeholder={mode === 'socks5' ? '1080' : '8080'}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="vpn-proxy-user">Utilisateur (optionnel)</label>
                  <input
                    id="vpn-proxy-user"
                    value={proxyUsername}
                    onChange={(e) => {
                      setProxyUsername(e.target.value);
                      setVerifyState({ status: 'idle' });
                    }}
                    placeholder="Identifiant proxy"
                  />
                </div>
                <div className="form-field vpn-span-2">
                  <label htmlFor="vpn-proxy-pw">
                    Mot de passe / Token proxy
                    {config?.hasProxyPassword && (
                      <span className="vpn-saved-tag">Enregistré (chiffré)</span>
                    )}
                  </label>
                  <div className="pw-input-wrap">
                    <input
                      id="vpn-proxy-pw"
                      type={showSecret ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={proxyPassword}
                      onChange={(e) => {
                        setProxyPassword(e.target.value);
                        setVerifyState({ status: 'idle' });
                      }}
                      placeholder={
                        config?.hasProxyPassword
                          ? 'Laisser vide pour conserver le mot de passe'
                          : 'Mot de passe ou token du proxy'
                      }
                    />
                    <button
                      type="button"
                      className="pw-eye-btn"
                      onClick={() => setShowSecret((v) => !v)}
                      aria-label="Afficher ou masquer le mot de passe"
                    >
                      {showSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Live test feedback banner */}
            {verifyState.status !== 'idle' && (
              <div className={`smtp-live-status is-${verifyState.status}`}>
                {verifyState.status === 'checking' && <LoaderCircle size={16} className="campaign-spin" />}
                {verifyState.status === 'ok' && <CheckCircle2 size={16} />}
                {verifyState.status === 'error' && <XCircle size={16} />}
                <div>
                  <strong>
                    {verifyState.status === 'checking'
                      ? 'Test en direct de la clé API / du tunnel…'
                      : verifyState.status === 'ok'
                        ? 'Vérification réussie'
                        : 'Échec de vérification (reste inactif)'}
                  </strong>
                  {verifyState.message && <p>{verifyState.message}</p>}
                  {verifyState.warning && (
                    <p style={{ marginTop: 4, color: '#8a5300', fontWeight: 600 }}>{verifyState.warning}</p>
                  )}
                </div>
              </div>
            )}

            {config?.lastTestedAt && verifyState.status === 'idle' && (
              <div className={`vpn-last-meta ${config.lastTestError ? 'is-err' : 'is-ok'}`}>
                {config.lastTestError ? (
                  <>
                    <XCircle size={14} />
                    <span>Dernier échec : {config.lastTestError}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={14} />
                    <span>
                      Dernier test réussi : <strong>{config.lastExitIp || 'IP OK'}</strong>
                      {config.lastLatencyMs ? ` · ${config.lastLatencyMs} ms` : ''}
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="vpn-actions-row">
              <button
                type="button"
                className="button-secondary"
                onClick={() => void verifyLive()}
                disabled={verifyState.status === 'checking' || saving}
              >
                {verifyState.status === 'checking' ? (
                  <LoaderCircle size={14} className="campaign-spin" />
                ) : (
                  <Activity size={14} />
                )}
                Tester API / Tunnel
              </button>
              <div className="vpn-actions-right">
                <button type="submit" className="button-secondary" disabled={saving}>
                  <Save size={14} /> Enregistrer (Inactif)
                </button>
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => void saveConfig(true)}
                  disabled={saving}
                >
                  {saving ? <LoaderCircle size={14} className="campaign-spin" /> : <ShieldCheck size={14} />}
                  Vérifier &amp; Activer
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT: Smart Split-Tunneling Rules */}
          <div className="vpn-col-card">
            <div className="vpn-col-head">
              <div>
                <strong>2. Routage intelligent (Split-Tunneling)</strong>
                <small>N’active le VPN que pour vos autres e-mails — jamais forcé sur Gmail</small>
              </div>
              <Route size={18} style={{ color: '#0FA3B1' }} />
            </div>

            <div className="vpn-policy-list">
              {(
                [
                  {
                    id: 'other_only',
                    title: 'Autres e-mails uniquement (Recommandé)',
                    desc: 'Gmail, Outlook, Yahoo et iCloud restent en direct. Tout autre serveur SMTP passe automatiquement par le VPN / Proxy.',
                  },
                  {
                    id: 'custom_only',
                    title: 'Serveurs personnalisés / VPS uniquement',
                    desc: 'Seuls « Autre serveur SMTP » et « VPS Postal / Postfix » utilisent le tunnel. Tous les fournisseurs connus restent directs.',
                  },
                  {
                    id: 'all_smtp',
                    title: 'Tout le trafic SMTP (sauf exclus manuellement)',
                    desc: 'Route tous les comptes SMTP via le tunnel, sauf ceux réglés sur « Jamais / Direct ».',
                  },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.id}
                  className={`vpn-policy-card ${routingPolicy === opt.id ? 'is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="vpn-routing-policy"
                    checked={routingPolicy === opt.id}
                    onChange={() => setRoutingPolicy(opt.id)}
                  />
                  <div>
                    <strong>{opt.title}</strong>
                    <p>{opt.desc}</p>
                  </div>
                </label>
              ))}
            </div>

            {routingPolicy !== 'all_smtp' && (
              <div className="vpn-bypass-box">
                <div className="vpn-bypass-head">
                  <span>Messageries exclues du VPN (connexion directe) :</span>
                  <button
                    type="button"
                    className="vpn-reset-link"
                    onClick={() => setBypassDomains(DEFAULT_BYPASS_DOMAINS)}
                  >
                    <RotateCcw size={11} /> Par défaut
                  </button>
                </div>
                <div className="vpn-group-chips">
                  {TRUSTED_PROVIDER_GROUPS.map((grp) => {
                    const checked = grp.domains.every((d) => bypassDomains.includes(d));
                    return (
                      <button
                        key={grp.id}
                        type="button"
                        className={`vpn-chip ${checked ? 'is-excluded' : ''}`}
                        onClick={() => toggleGroupDomains(grp.domains)}
                      >
                        {checked ? <ShieldOff size={12} /> : <Shield size={12} />}
                        {grp.label}
                      </button>
                    );
                  })}
                </div>
                <div className="vpn-domain-add-row">
                  <input
                    value={customDomainInput}
                    onChange={(e) => setCustomDomainInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addCustomBypassDomain();
                      }
                    }}
                    placeholder="Ajouter un domaine à exclure (ex. proton.me, orange.fr)"
                  />
                  <button type="button" className="button-secondary" onClick={addCustomBypassDomain}>
                    Exclure
                  </button>
                </div>
                <div className="vpn-domain-tags">
                  {bypassDomains.map((d) => (
                    <span key={d} className="vpn-domain-tag">
                      {d}
                      <button type="button" onClick={() => removeBypassDomain(d)} aria-label={`Retirer ${d}`}>
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Live Routing Preview per connected SMTP Account */}
            <div className="vpn-preview-box">
              <div className="vpn-preview-title">
                <Server size={13} /> Aperçu en direct pour vos comptes SMTP ({accounts.length})
              </div>
              {routingPreview.length === 0 ? (
                <p className="vpn-preview-empty">
                  Aucun compte SMTP enregistré. Dès que vous ajoutez Gmail (exclu → Direct) et un autre serveur mail (→ Via VPN / Proxy), le routage s’affiche ici.
                </p>
              ) : (
                <div className="vpn-preview-list">
                  {routingPreview.map(({ acc, decision }) => (
                    <div key={acc.id} className="vpn-preview-row">
                      <div>
                        <strong>{acc.fromEmail}</strong>
                        <small>{acc.host}:{acc.port}</small>
                      </div>
                      <span
                        className={`vpn-route-badge is-${decision.badge}`}
                        title={decision.reason}
                      >
                        {decision.badge === 'vpn'
                          ? 'Via VPN / Proxy'
                          : decision.badge === 'direct_excluded'
                            ? 'Direct (exclu)'
                            : 'Direct (VPN off)'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </form>
      )}

      {/* Spacious VPN Documentation Modal (Free & Paid) */}
      {docOpen && (
        <div
          className="dialog-backdrop smtp-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Documentation VPN gratuits et payants"
          onClick={() => setDocOpen(false)}
        >
          <motion.div
            className="dialog-card vpn-doc-modal"
            initial={{ opacity: 0, y: 14, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="smtp-modal-header">
              <div className="smtp-modal-title-wrap">
                <span className="smtp-modal-badge" style={{ background: '#e6f5f7', color: '#0a7984' }}>
                  <BookOpen size={20} />
                </span>
                <div>
                  <span className="eyebrow text-teal">DOCUMENTATION VPN &amp; PROXY · GRATUIT &amp; PAYANT (2026)</span>
                  <h2>Comparer les meilleurs VPN &amp; Proxys API / SOCKS5</h2>
                  <p className="smtp-modal-subtitle">
                    Compatibilité réelle avec les ports SMTP (<strong>25 / 465 / 587</strong>), tarifs vérifiés, accès <strong>API / Token</strong> et règles pour éviter tout blocage sur Gmail / Outlook.
                  </p>
                </div>
              </div>
              <button type="button" className="smtp-close-btn" onClick={() => setDocOpen(false)} aria-label="Fermer">
                <X size={18} />
              </button>
            </div>

            <div className="vpn-doc-toolbar">
              <div className="smtp-filter-tabs">
                {(
                  [
                    { id: 'all', label: `Tous (${VPN_PROVIDER_PRESETS.length})` },
                    { id: 'free', label: 'Avec offre gratuite' },
                    { id: 'paid', label: 'Payant / Pro' },
                    { id: 'smtp_ok', label: 'SMTP 465/587 OK' },
                    { id: 'api_proxy', label: 'API / Proxy' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`smtp-filter-tab ${docFilter === t.id ? 'is-active' : ''}`}
                    onClick={() => setDocFilter(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="smtp-provider-search">
                <Search size={14} />
                <input
                  value={docQuery}
                  onChange={(e) => setDocQuery(e.target.value)}
                  placeholder="Rechercher un VPN, proxy, prix…"
                />
              </div>
            </div>

            <div className="vpn-doc-banner">
              <AlertTriangle size={15} />
              <div>
                <strong>Règle essentielle de délivrabilité &amp; sécurité :</strong> Les fournisseurs de proxys HTTP/résidentiels (Webshare, Decodo, IPRoyal, Bright Data, Oxylabs) <strong>bloquent les ports SMTP 25, 465 et 587</strong> pour empêcher le spam. Pour faire passer du <strong>vrai trafic SMTP</strong> par une autre IP depuis Vercel, utilisez un <strong>VPS SOCKS5/HTTP dédié</strong> (Dante / Gost / 3proxy) — et gardez toujours <strong>SPF / DKIM / DMARC</strong> configurés ainsi que Gmail/Outlook exclus du VPN.
              </div>
            </div>

            <div className="vpn-doc-grid">
              {filteredDocs.map((p) => (
                <article key={p.key} className="vpn-doc-card">
                  <div className="vpn-doc-card-head">
                    <span className="provider-card-badge-icon" style={{ background: p.bg, color: p.color }}>
                      {p.short}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>{p.name}</strong>
                      <div className="vpn-doc-badges">
                        <span className="vpn-doc-tier">{p.badge}</span>
                        <span
                          className={`vpn-doc-smtp is-${p.smtpPortsStatus}`}
                        >
                          {p.smtpPortsStatus === 'ok_465_587'
                            ? 'SMTP 465/587 OK'
                            : p.smtpPortsStatus === 'blocked_all_smtp'
                              ? 'SMTP bloqué (HTTP/IP)'
                              : 'Desktop / VPS requis'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="vpn-doc-summary">{p.summary}</p>

                  <div className="vpn-doc-specs">
                    <div>
                      <span>Gratuit</span>
                      <strong>{p.freeQuota}</strong>
                    </div>
                    <div>
                      <span>Payant (2026)</span>
                      <strong>{p.paidPrice}</strong>
                    </div>
                    <div>
                      <span>Protocole / API</span>
                      <strong>{p.protocols}</strong>
                    </div>
                    <div>
                      <span>Ports SMTP</span>
                      <strong>{p.smtpPortsLabel}</strong>
                    </div>
                  </div>

                  <div className="vpn-doc-gmail">
                    <strong>Gmail &amp; Outlook :</strong> {p.gmailNote}
                  </div>

                  <ol className="vpn-doc-steps">
                    {p.setupSteps.map((step, i) => (
                      <li key={i}>{step}</li>
                    ))}
                  </ol>

                  <div className="vpn-doc-card-footer">
                    <a href={p.officialUrl} target="_blank" rel="noopener noreferrer" className="vpn-doc-link">
                      Site officiel <ExternalLink size={12} />
                    </a>
                    <button type="button" className="button-primary vpn-use-btn" onClick={() => applyPreset(p)}>
                      Configurer ce VPN
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
