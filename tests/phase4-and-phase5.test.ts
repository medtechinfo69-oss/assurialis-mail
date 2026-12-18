import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildBreakdowns,
  buildContactEngagementRows,
  buildFunnel,
  buildHeatmap,
  buildTimeSeries,
  buildTopLinks,
  computeKpis,
  computeTrends,
  filterContactRows,
  safeRate,
  type RawDelivery,
  type RawEvent,
} from '@/lib/analytics';
import {
  deriveCampaignToken,
  getPublicAppOrigin,
  sha256Hex,
  signTrackedLink,
  verifyMailWebhookSignature,
  verifyTrackedLinkSignature,
} from '@/lib/campaign-security';
import { detectClientInfo, extractGeoInfo } from '@/lib/campaign-tracking';
import { getWarmupLimits, validateWarmupLimits } from '@/lib/deliverability/warmup';
import { buildComplianceHeaders } from '@/lib/email/headers';
import {
  formatSmtpError,
  isConsumerMailbox,
  isEmailAllowedByEnv,
  isSafeSmtpHost,
  isSmtpAuthOrConnectError,
  sanitizeHeaderValue,
  SMTP_PRESETS,
  smtpAccountCreateSchema,
  smtpVerifySchema,
  toSafeSmtpAccount,
} from '@/lib/email/smtp-accounts';
import { decryptSecret, encryptSecret } from '@/lib/security';

const TEST_SECRET = 'test-auth-secret-minimum-32-characters-long-1234';
const TEST_WEBHOOK_SECRET = 'test-webhook-secret-minimum-32-chars-5678';

describe('campaign-security', () => {
  const originalAuth = process.env.AUTH_SECRET;
  const originalWebhook = process.env.MAIL_WEBHOOK_SECRET;
  const originalAppUrl = process.env.APP_URL;

  beforeEach(() => {
    process.env.AUTH_SECRET = TEST_SECRET;
    process.env.MAIL_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    process.env.APP_URL = 'https://assurialis-mail.vercel.app';
  });

  afterEach(() => {
    process.env.AUTH_SECRET = originalAuth;
    process.env.MAIL_WEBHOOK_SECRET = originalWebhook;
    process.env.APP_URL = originalAppUrl;
  });

  it('derives deterministic purpose-separated tokens', () => {
    const openTok = deriveCampaignToken('tracking', 'del-1');
    const unsubTok = deriveCampaignToken('unsubscribe', 'del-1');
    const otherTok = deriveCampaignToken('tracking', 'del-2');
    expect(openTok).toBe(deriveCampaignToken('tracking', 'del-1'));
    expect(openTok).not.toBe(unsubTok);
    expect(openTok).not.toBe(otherTok);
    expect(sha256Hex(openTok)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('signs and verifies tracked click links', () => {
    const token = deriveCampaignToken('tracking', 'del-1');
    const url = 'https://www.assurialis.fr/devis-auto';
    const sig = signTrackedLink(token, 'block-cta-1', url);
    expect(verifyTrackedLinkSignature(token, 'block-cta-1', url, sig)).toBe(true);
    expect(verifyTrackedLinkSignature(token, 'block-cta-2', url, sig)).toBe(false);
    expect(verifyTrackedLinkSignature(token, 'block-cta-1', 'https://evil.example', sig)).toBe(false);
    expect(verifyTrackedLinkSignature(token, 'block-cta-1', url, 'not-hex')).toBe(false);
  });

  it('verifies HMAC mail webhook signatures and rejects stale timestamps', () => {
    const now = 1_765_000_000_000;
    const timestamp = String(Math.floor(now / 1000));
    const rawBody = JSON.stringify({ eventId: 'evt-1', type: 'bounce', messageId: 'assurialis.1@assurialis.fr' });
    const digest = createHmac('sha256', TEST_WEBHOOK_SECRET).update(`${timestamp}.${rawBody}`).digest('hex');

    expect(verifyMailWebhookSignature({ rawBody, timestamp, signature: `sha256=${digest}`, now })).toBe(true);
    expect(verifyMailWebhookSignature({ rawBody: `${rawBody} `, timestamp, signature: `sha256=${digest}`, now })).toBe(false);
    expect(
      verifyMailWebhookSignature({
        rawBody,
        timestamp: String(Math.floor(now / 1000) - 600),
        signature: `sha256=${digest}`,
        now,
      }),
    ).toBe(false);
  });

  it('validates APP_URL origin strictly', () => {
    expect(getPublicAppOrigin()).toBe('https://assurialis-mail.vercel.app');
    process.env.APP_URL = 'https://assurialis-mail.vercel.app/subpath';
    expect(() => getPublicAppOrigin()).toThrow();
  });
});

describe('campaign-tracking', () => {
  it('classifies Apple MPP, proxies, scanners, and real clients', () => {
    expect(detectClientInfo('Mozilla/5.0')).toMatchObject({ device: 'Proxy / Bot', isMachineOpen: true });
    expect(
      detectClientInfo('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'),
    ).toMatchObject({ emailClient: 'Apple Mail (MPP)', isMachineOpen: true });
    expect(detectClientInfo('GoogleImageProxy')).toMatchObject({ emailClient: 'Gmail (Proxy)', isMachineOpen: false });
    expect(detectClientInfo('Barracuda Email Security Scanner')).toMatchObject({ isMachineOpen: true });
    expect(
      detectClientInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'),
    ).toMatchObject({ device: 'Mobile', emailClient: 'Safari / Webmail', isMachineOpen: false });
    expect(
      detectClientInfo('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Chrome/120.0.0.0'),
    ).toMatchObject({ device: 'Tablette', isMachineOpen: false });
    expect(detectClientInfo('Microsoft Outlook 16.0')).toMatchObject({ device: 'Bureau', emailClient: 'Outlook', isMachineOpen: false });
  });

  it('extracts geo headers safely', () => {
    const headers = new Headers({
      'x-vercel-ip-country': 'fr',
      'x-vercel-ip-city': 'Saint-%C3%89tienne',
      'x-vercel-ip-country-region': 'ARA',
    });
    expect(extractGeoInfo(headers)).toEqual({ country: 'FR', city: 'Saint-Étienne', region: 'ARA' });
    expect(extractGeoInfo(new Headers({ 'x-vercel-ip-country': 'INVALID' }))).toEqual({
      country: null,
      city: null,
      region: null,
    });
  });
});

describe('analytics engine', () => {
  const deliveries: RawDelivery[] = [
    {
      id: 'd1', campaignId: 'c1', campaignName: 'Auto Q4', contactId: 'u1',
      email: 'alice@example.fr', prenom: 'Alice', nom: 'Martin', contactStatus: 'ACTIVE',
      engagementScore: 80, status: 'SENT', sentAt: '2026-12-10T09:00:00Z', deliveredAt: '2026-12-10T09:00:05Z',
      firstOpenedAt: '2026-12-10T10:00:00Z', lastOpenedAt: '2026-12-10T10:30:00Z', openCount: 2,
      firstClickedAt: '2026-12-10T10:31:00Z', lastClickedAt: '2026-12-10T10:32:00Z', clickCount: 2,
    },
    {
      id: 'd2', campaignId: 'c1', campaignName: 'Auto Q4', contactId: 'u2',
      email: 'bob@example.fr', prenom: 'Bob', nom: 'Durand', contactStatus: 'ACTIVE',
      engagementScore: 20, status: 'SENT', sentAt: '2026-12-10T09:00:00Z', deliveredAt: '2026-12-10T09:00:05Z',
      firstOpenedAt: '2026-12-10T11:00:00Z', lastOpenedAt: '2026-12-10T11:00:00Z', openCount: 1,
      firstClickedAt: null, lastClickedAt: null, clickCount: 0,
    },
    {
      id: 'd3', campaignId: 'c1', campaignName: 'Auto Q4', contactId: 'u3',
      email: 'claire@example.fr', prenom: 'Claire', nom: 'Petit', contactStatus: 'BOUNCED',
      engagementScore: 0, status: 'BOUNCED', sentAt: '2026-12-10T09:00:00Z', deliveredAt: null,
      firstOpenedAt: null, lastOpenedAt: null, openCount: 0,
      firstClickedAt: null, lastClickedAt: null, clickCount: 0,
    },
    {
      id: 'd4', campaignId: 'c1', campaignName: 'Auto Q4', contactId: 'u4',
      email: 'david@example.fr', prenom: 'David', nom: 'Leroy', contactStatus: 'UNSUBSCRIBED',
      engagementScore: 10, status: 'UNSUBSCRIBED', sentAt: '2026-12-10T09:00:00Z', deliveredAt: '2026-12-10T09:00:05Z',
      firstOpenedAt: '2026-12-10T12:00:00Z', lastOpenedAt: '2026-12-10T12:00:00Z', openCount: 1,
      firstClickedAt: null, lastClickedAt: null, clickCount: 0,
    },
  ];

  const events: RawEvent[] = [
    {
      id: 'e1', campaignId: 'c1', deliveryId: 'd1', type: 'OPEN', url: null,
      metadata: { device: 'Mobile', emailClient: 'Safari / Webmail', isMachineOpen: false, country: 'FR', city: 'Paris' },
      occurredAt: '2026-12-10T10:00:00Z',
    },
    {
      id: 'e2', campaignId: 'c1', deliveryId: 'd1', type: 'OPEN', url: null,
      metadata: { device: 'Bureau', emailClient: 'Chrome / Webmail', isMachineOpen: false, country: 'FR', city: 'Lyon' },
      occurredAt: '2026-12-10T10:30:00Z',
    },
    {
      id: 'e3', campaignId: 'c1', deliveryId: 'd1', type: 'CLICK', url: 'https://www.assurialis.fr/auto',
      metadata: { device: 'Bureau', emailClient: 'Chrome / Webmail', isMachineOpen: false, country: 'FR', city: 'Lyon', blockId: 'cta-1' },
      occurredAt: '2026-12-10T10:31:00Z',
    },
    {
      id: 'e4', campaignId: 'c1', deliveryId: 'd1', type: 'CLICK', url: 'https://www.assurialis.fr/contact',
      metadata: { device: 'Bureau', emailClient: 'Chrome / Webmail', isMachineOpen: false, country: 'FR', city: 'Lyon', blockId: 'cta-2' },
      occurredAt: '2026-12-10T10:32:00Z',
    },
    {
      id: 'e5', campaignId: 'c1', deliveryId: 'd2', type: 'OPEN', url: null,
      metadata: { device: 'Proxy / Bot', emailClient: 'Apple Mail (MPP)', isMachineOpen: true, country: 'FR', city: 'Paris' },
      occurredAt: '2026-12-10T11:00:00Z',
    },
    {
      id: 'e6', campaignId: 'c1', deliveryId: 'd4', type: 'OPEN', url: null,
      metadata: { device: 'Mobile', emailClient: 'iOS Mail', isMachineOpen: false, country: 'TN', city: 'Sousse' },
      occurredAt: '2026-12-10T12:00:00Z',
    },
  ];

  it('computes KPIs with and without Apple MPP machine opens', () => {
    expect(safeRate(1, 0)).toBe(0);
    const all = computeKpis(deliveries, events, false);
    expect(all.sent).toBe(4);
    expect(all.delivered).toBe(3);
    expect(all.deliveryRate).toBe(75);
    expect(all.uniqueOpens).toBe(3);
    expect(all.machineOpensTotal).toBe(1);
    expect(all.openRate).toBe(100);
    expect(all.clicksTotal).toBe(2);
    expect(all.uniqueClicks).toBe(1);
    expect(all.ctor).toBe(33.3);
    expect(all.bounceRate).toBe(25);

    const humanOnly = computeKpis(deliveries, events, true);
    expect(humanOnly.uniqueOpens).toBe(2);
    expect(humanOnly.opensTotal).toBe(3);
    expect(humanOnly.openRate).toBe(66.7);
    expect(humanOnly.ctor).toBe(50);

    const trends = computeTrends(humanOnly, all);
    expect(trends.openRate).toBe(-33.3);
    expect(trends.ctor).toBe(16.7);
  });

  it('builds funnel, time series, 7x24 heatmap, breakdowns, and top links', () => {
    const kpis = computeKpis(deliveries, events, true);
    const funnel = buildFunnel(kpis);
    expect(funnel).toHaveLength(4);
    expect(funnel[0]?.count).toBe(4);
    expect(funnel[3]?.count).toBe(1);

    const series = buildTimeSeries(events, true);
    expect(series.length).toBeGreaterThanOrEqual(2);
    expect(series.reduce((sum, p) => sum + p.clicks, 0)).toBe(2);

    const heatmap = buildHeatmap(events, true);
    expect(heatmap).toHaveLength(168);
    expect(heatmap.reduce((sum, c) => sum + c.total, 0)).toBe(5);

    const breakdowns = buildBreakdowns(events, true);
    expect(breakdowns.devices[0]?.name).toBe('Bureau');
    expect(breakdowns.countries.map((c) => c.name)).toContain('Tunisie (TN)');

    const links = buildTopLinks(events);
    expect(links).toHaveLength(2);
    expect(links[0]?.sharePercent).toBe(50);
  });

  it('filters per-contact engagement rows accurately', () => {
    const rows = buildContactEngagementRows(deliveries, events);
    expect(filterContactRows(rows, 'hot_leads').map((r) => r.email)).toEqual(['alice@example.fr']);
    expect(filterContactRows(rows, 'opened_not_clicked', '', false).map((r) => r.email)).toEqual(['bob@example.fr', 'david@example.fr']);
    expect(filterContactRows(rows, 'opened_not_clicked', '', true).map((r) => r.email)).toEqual(['david@example.fr']);
    expect(filterContactRows(rows, 'bounced').map((r) => r.email)).toEqual(['claire@example.fr']);
    expect(filterContactRows(rows, 'unsubscribed').map((r) => r.email)).toEqual(['david@example.fr']);
    expect(filterContactRows(rows, 'all', 'sousse')).toEqual([]);
    expect(filterContactRows(rows, 'all', 'martin').map((r) => r.email)).toEqual(['alice@example.fr']);
  });
});

describe('compliance headers & warmup limits', () => {
  it('enforces HTTPS List-Unsubscribe one-click headers', () => {
    const headers = buildComplianceHeaders({
      replyTo: 'contact@assurialis.fr',
      unsubscribeUrl: 'https://assurialis-mail.vercel.app/unsubscribe?token=abc',
      unsubscribeMailto: 'mailto:desinscription@assurialis.fr',
    });
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    expect(headers['List-Unsubscribe']).toContain('<https://assurialis-mail.vercel.app/unsubscribe?token=abc>');
    expect(() => buildComplianceHeaders({ unsubscribeUrl: 'http://insecure.example/unsub' })).toThrow();
  });

  it('computes and validates warmup limits', () => {
    expect(validateWarmupLimits([50, 100, 200])).toBeNull();
    expect(validateWarmupLimits([100, 50, 200])).not.toBeNull();
    expect(validateWarmupLimits([50, 100])).not.toBeNull();

    const start = new Date('2026-12-01T00:00:00Z');
    expect(
      getWarmupLimits(
        { warmupEnabled: true, warmupStartedAt: start, dailyLimits: [50, 150, 500], hourlyLimit: 100 },
        new Date('2026-12-01T12:00:00Z'),
      ),
    ).toMatchObject({ dayIndex: 0, dailyLimit: 50, hourlyLimit: 50 });

    expect(
      getWarmupLimits(
        { warmupEnabled: true, warmupStartedAt: start, dailyLimits: [50, 150, 500], hourlyLimit: 100 },
        new Date('2026-12-03T12:00:00Z'),
      ),
    ).toMatchObject({ dayIndex: 2, dailyLimit: 500, hourlyLimit: 100 });
  });
});

describe('multi-sender SMTP accounts', () => {
  const originalAuth = process.env.AUTH_SECRET;
  const originalFrom = process.env.SMTP_FROM_EMAIL;
  const originalAllowed = process.env.SMTP_ALLOWED_FROM;

  beforeEach(() => {
    process.env.AUTH_SECRET = TEST_SECRET;
    process.env.SMTP_FROM_EMAIL = 'medtechinfo69@gmail.com';
    process.env.SMTP_ALLOWED_FROM = 'contact@assurialis.fr, devis@assurialis.fr';
  });

  afterEach(() => {
    process.env.AUTH_SECRET = originalAuth;
    process.env.SMTP_FROM_EMAIL = originalFrom;
    process.env.SMTP_ALLOWED_FROM = originalAllowed;
  });

  it('validates SMTP hosts safely and blocks internal/private targets', () => {
    expect(isSafeSmtpHost('smtp.gmail.com')).toBe(true);
    expect(isSafeSmtpHost('in-v3.mailjet.com')).toBe(true);
    expect(isSafeSmtpHost('ssl0.ovh.net')).toBe(true);
    expect(isSafeSmtpHost('localhost')).toBe(false);
    expect(isSafeSmtpHost('127.0.0.1')).toBe(false);
    expect(isSafeSmtpHost('169.254.169.254')).toBe(false);
    expect(isSafeSmtpHost('192.168.1.10')).toBe(false);
    expect(isSafeSmtpHost('https://smtp.gmail.com')).toBe(false);
    expect(isSafeSmtpHost('smtp.local')).toBe(false);
  });

  it('supports primary SMTP_FROM_EMAIL plus SMTP_ALLOWED_FROM allowlist', () => {
    expect(isEmailAllowedByEnv('medtechinfo69@gmail.com')).toBe(true);
    expect(isEmailAllowedByEnv('CONTACT@assurialis.fr')).toBe(true);
    expect(isEmailAllowedByEnv('devis@assurialis.fr')).toBe(true);
    expect(isEmailAllowedByEnv('unknown@example.com')).toBe(false);
  });

  it('detects consumer mailboxes and sanitizes header values', () => {
    expect(isConsumerMailbox('smtp.gmail.com', 'medtechinfo69@gmail.com')).toBe(true);
    expect(isConsumerMailbox('in-v3.mailjet.com', 'contact@assurialis.fr')).toBe(false);
    expect(sanitizeHeaderValue('Assurialis\r\nBcc: evil@x.com')).toBe('Assurialis  Bcc: evil@x.com');
  });

  it('encrypts/decrypts SMTP passwords and strips ciphertext from API responses', () => {
    const encrypted = encryptSecret('sample-secret-value');
    expect(encrypted).toMatch(/^v1\./);
    expect(encrypted).not.toContain('sample-secret-value');
    expect(decryptSecret(encrypted)).toBe('sample-secret-value');

    const safe = toSafeSmtpAccount({
      id: 'acc-1',
      label: 'Gmail secondaire',
      providerPreset: 'gmail',
      host: 'smtp.gmail.com',
      port: 465,
      username: 'other@gmail.com',
      encryptedPassword: encrypted,
      fromEmail: 'other@gmail.com',
      fromName: 'Assurialis',
      replyTo: null,
      dailyLimit: 400,
      isDefault: false,
      isEnabled: true,
      lastTestedAt: null,
      lastTestError: null,
      createdAt: new Date('2026-12-15T10:00:00Z'),
      updatedAt: new Date('2026-12-15T10:00:00Z'),
    });
    expect('encryptedPassword' in safe).toBe(false);
    expect(safe.hasPassword).toBe(true);
    expect(safe.isConsumer).toBe(true);
  });

  it('validates account payloads and formats SMTP auth errors cleanly', () => {
    const ok = smtpAccountCreateSchema.safeParse({
      label: 'Mailjet Assurialis',
      providerPreset: 'mailjet',
      host: 'in-v3.mailjet.com',
      port: 587,
      username: 'mj-api-key',
      password: 'mj-secret-key',
      fromEmail: 'contact@assurialis.fr',
      fromName: 'Assurialis',
      dailyLimit: 200,
    });
    expect(ok.success).toBe(true);

    const sesHighVol = smtpAccountCreateSchema.safeParse({
      label: 'Amazon SES 50k/j',
      providerPreset: 'ses',
      host: 'email-smtp.eu-west-1.amazonaws.com',
      port: 587,
      username: 'AKIAEXAMPLE',
      password: 'smtp-password-example',
      fromEmail: 'contact@assurialis.fr',
      fromName: 'Assurialis',
      dailyLimit: 50000,
    });
    expect(sesHighVol.success).toBe(true);

    const removedBrevo = smtpAccountCreateSchema.safeParse({
      label: 'Brevo',
      providerPreset: 'brevo',
      host: 'smtp-relay.brevo.com',
      port: 587,
      username: 'u',
      password: 'password',
      fromEmail: 'contact@assurialis.fr',
      fromName: 'Assurialis',
    });
    expect(removedBrevo.success).toBe(false);

    // Default state for new accounts must be INACTIF (isEnabled: false).
    expect(ok.success && ok.data.isEnabled).toBe(false);
    expect(sesHighVol.success && sesHighVol.data.isEnabled).toBe(false);

    // Every non-custom preset must have a valid safe host, supported port, and literal usernames where required.
    for (const p of SMTP_PRESETS) {
      expect([25, 443, 465, 587, 2525]).toContain(p.port);
      if (p.host) expect(isSafeSmtpHost(p.host)).toBe(true);
    }
    expect(SMTP_PRESETS.find((p) => p.key === 'twilio_email')?.host).toBe('comms.twilio.com');
    expect(SMTP_PRESETS.find((p) => p.key === 'resend')?.defaultUsername).toBe('resend');
    expect(SMTP_PRESETS.find((p) => p.key === 'mailtrap')?.defaultUsername).toBe('api');
    expect(SMTP_PRESETS.find((p) => p.key === 'zeptomail')?.defaultUsername).toBe('emailapikey');

    // Verify schema rejects SSRF targets and accepts valid SMTP probes.
    expect(smtpVerifySchema.safeParse({ host: '127.0.0.1', port: 587, username: 'u', password: 'secret' }).success).toBe(false);
    expect(smtpVerifySchema.safeParse({ providerPreset: 'twilio_email', host: 'comms.twilio.com', port: 443, username: 'AC123', password: 'rotated-token' }).success).toBe(true);

    // Translate emailjs numeric SMTPErrorStates and authorization.failed cleanly.
    expect(formatSmtpError(Object.assign(new Error('authorization.failed'), { code: 3 }))).toContain('Authentification SMTP refusée');
    expect(isSmtpAuthOrConnectError(Object.assign(new Error('authorization.failed'), { code: 3 }))).toBe(true);
    expect(formatSmtpError(Object.assign(new Error('timeout'), { code: 4 }))).toContain('Délai dépassé');
    expect(formatSmtpError(Object.assign(new Error('connect'), { code: 1 }))).toContain('Connexion au serveur SMTP impossible');
    expect(formatSmtpError(Object.assign(new Error('no auth'), { code: 7 }))).toContain('Méthode d’authentification non supportée');
    expect(formatSmtpError(new Error('550 sender address not verified'))).toContain('non vérifiée');
    expect(formatSmtpError(new Error('535-5.7.8 Username and Password not accepted'))).toContain('Authentification SMTP refusée');
  });
});
