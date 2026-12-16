import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BYPASS_DOMAINS,
  extractProxyFromApiJson,
  isSafeApiEndpoint,
  isSafeProxyHost,
  normalizeDomainList,
  shouldUseVpnForAccount,
  VPN_PROVIDER_PRESETS,
} from '@/lib/network/vpn-proxy';
import { dotStuffMime } from '@/lib/email/proxied-smtp';

describe('VPN / Proxy conditional routing & security', () => {
  it('routes non-Gmail/non-Outlook accounts through VPN while bypassing trusted providers', () => {
    const activeCfg = {
      enabled: true,
      routingPolicy: 'other_only',
      bypassDomains: DEFAULT_BYPASS_DOMAINS,
    };

    const gmail = shouldUseVpnForAccount(activeCfg, {
      fromEmail: 'contact@gmail.com',
      host: 'smtp.gmail.com',
      providerPreset: 'gmail',
      vpnMode: 'auto',
    });
    expect(gmail.useVpn).toBe(false);
    expect(gmail.badge).toBe('direct_excluded');

    const outlook = shouldUseVpnForAccount(activeCfg, {
      fromEmail: 'team@outlook.fr',
      host: 'smtp-mail.outlook.com',
      providerPreset: 'outlook',
      vpnMode: 'auto',
    });
    expect(outlook.useVpn).toBe(false);

    const workspace = shouldUseVpnForAccount(activeCfg, {
      fromEmail: 'hello@assurialis.fr',
      host: 'smtp.gmail.com',
      providerPreset: 'workspace',
      vpnMode: 'auto',
    });
    expect(workspace.useVpn).toBe(false);

    const otherMail = shouldUseVpnForAccount(activeCfg, {
      fromEmail: 'news@autre-domaine.fr',
      host: 'mail.autre-domaine.fr',
      providerPreset: 'custom',
      vpnMode: 'auto',
    });
    expect(otherMail.useVpn).toBe(true);
    expect(otherMail.badge).toBe('vpn');
  });

  it('respects VPN inactive flag and per-account always/never overrides', () => {
    const inactive = {
      enabled: false,
      routingPolicy: 'other_only',
      bypassDomains: DEFAULT_BYPASS_DOMAINS,
    };
    expect(
      shouldUseVpnForAccount(inactive, {
        fromEmail: 'news@autre-domaine.fr',
        host: 'mail.autre-domaine.fr',
        vpnMode: 'always',
      }).useVpn,
    ).toBe(false);

    const active = {
      enabled: true,
      routingPolicy: 'other_only',
      bypassDomains: DEFAULT_BYPASS_DOMAINS,
    };
    expect(
      shouldUseVpnForAccount(active, {
        fromEmail: 'user@gmail.com',
        host: 'smtp.gmail.com',
        vpnMode: 'always',
      }).useVpn,
    ).toBe(true);
    expect(
      shouldUseVpnForAccount(active, {
        fromEmail: 'news@autre-domaine.fr',
        host: 'mail.autre-domaine.fr',
        vpnMode: 'never',
      }).useVpn,
    ).toBe(false);
  });

  it('supports custom_only routing policy', () => {
    const cfg = {
      enabled: true,
      routingPolicy: 'custom_only',
      bypassDomains: DEFAULT_BYPASS_DOMAINS,
    };
    expect(
      shouldUseVpnForAccount(cfg, {
        fromEmail: 'news@assurialis.fr',
        host: 'in-v3.mailjet.com',
        providerPreset: 'mailjet',
      }).useVpn,
    ).toBe(false);
    expect(
      shouldUseVpnForAccount(cfg, {
        fromEmail: 'news@assurialis.fr',
        host: 'postal.mon-vps.fr',
        providerPreset: 'selfhosted',
      }).useVpn,
    ).toBe(true);
  });

  it('blocks SSRF/private proxy hosts and non-HTTPS API endpoints', () => {
    expect(isSafeProxyHost('127.0.0.1')).toBe(false);
    expect(isSafeProxyHost('localhost')).toBe(false);
    expect(isSafeProxyHost('169.254.169.254')).toBe(false);
    expect(isSafeProxyHost('10.0.0.1')).toBe(false);
    expect(isSafeProxyHost('192.168.1.10')).toBe(false);
    expect(isSafeProxyHost('172.16.5.2')).toBe(false);
    expect(isSafeProxyHost('51.15.12.34')).toBe(true);
    expect(isSafeProxyHost('proxy.mon-vps.fr')).toBe(true);

    expect(isSafeApiEndpoint('http://proxy.webshare.io/api/v2/proxy/list/')).toBe(false);
    expect(isSafeApiEndpoint('https://127.0.0.1/api')).toBe(false);
    expect(isSafeApiEndpoint('https://proxy.webshare.io/api/v2/proxy/list/')).toBe(true);
  });

  it('extracts proxy config from Webshare and custom API JSON payloads', () => {
    const ws = extractProxyFromApiJson(
      {
        count: 10,
        results: [
          {
            proxy_address: '45.82.10.22',
            port: 8080,
            username: 'u1',
            password: 'p1',
            country_code: 'FR',
            valid: true,
          },
        ],
      },
      'webshare',
    );
    expect(ws.proxy?.host).toBe('45.82.10.22');
    expect(ws.proxy?.smtpCompatible).toBe(false);
    expect(ws.country).toBe('FR');
    expect(ws.count).toBe(10);

    const custom = extractProxyFromApiJson(
      {
        host: 'proxy.example.com',
        port: 1080,
        protocol: 'socks5',
        username: 'bot',
        password: 'secret',
        exitIp: '51.75.10.2',
      },
      'custom_api',
    );
    expect(custom.proxy?.protocol).toBe('socks5');
    expect(custom.proxy?.smtpCompatible).toBe(true);
    expect(custom.exitIp).toBe('51.75.10.2');
  });

  it('keeps VPN presets free of Brevo and flags SMTP-blocked providers accurately', () => {
    expect(VPN_PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(10);
    expect(JSON.stringify(VPN_PROVIDER_PRESETS).toLowerCase()).not.toContain('brevo');
    expect(VPN_PROVIDER_PRESETS.find((p) => p.key === 'webshare')?.smtpPortsStatus).toBe('blocked_all_smtp');
    expect(VPN_PROVIDER_PRESETS.find((p) => p.key === 'custom_socks5')?.smtpPortsStatus).toBe('ok_465_587');
    expect(normalizeDomainList(['@Gmail.com', '*.Outlook.FR', 'invalid', 'gmail.com'])).toEqual([
      'gmail.com',
      'outlook.fr',
    ]);
  });

  it('dot-stuffs MIME lines starting with a period per RFC 5321', () => {
    expect(dotStuffMime('.leading\nnormal\r\n.second\n..third')).toBe('..leading\r\nnormal\r\n..second\r\n...third');
  });
});
