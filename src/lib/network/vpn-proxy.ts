import net from 'node:net';
import tls from 'node:tls';
import {
  getPresetByKey,
  isPresetSmtpBlocked,
  type VpnMode,
} from '@/lib/network/vpn-catalog';

export * from '@/lib/network/vpn-catalog';

export type ResolvedProxyTarget = {
  protocol: 'socks5' | 'http' | 'https';
  host: string;
  port: number;
  username?: string;
  password?: string;
  providerPreset: string;
  smtpCompatible: boolean;
  warning?: string;
};

const PRIVATE_HOSTNAME_RE = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[0-1])\.|\[?::1\]?|.*\.local$|.*\.internal$)/i;
const PUBLIC_HOSTNAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function isSafeProxyHost(raw: string): boolean {
  const host = raw.trim().toLowerCase();
  if (!host || host.includes('://') || /[\s/\\:?#@\u0000-\u001f\u007f]/.test(host)) return false;
  if (PRIVATE_HOSTNAME_RE.test(host)) return false;
  if (net.isIPv4(host)) return !isPrivateIpv4(host);
  if (net.isIPv6(host)) return false;
  return PUBLIC_HOSTNAME_RE.test(host);
}

export function isSafeApiEndpoint(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    return isSafeProxyHost(parsed.hostname);
  } catch {
    return false;
  }
}

export function extractProxyFromApiJson(
  data: unknown,
  fallbackPreset: string,
): { proxy: ResolvedProxyTarget | null; exitIp: string | null; count?: number; country?: string | null } {
  if (!data || typeof data !== 'object') {
    return { proxy: null, exitIp: null };
  }
  const record = data as Record<string, unknown>;

  if (Array.isArray(record.results)) {
    const firstValid = record.results.find((entry) => {
      if (!entry || typeof entry !== 'object') return false;
      const e = entry as Record<string, unknown>;
      return typeof e.proxy_address === 'string' && typeof e.port === 'number' && e.valid !== false;
    }) as Record<string, unknown> | undefined;

    if (firstValid) {
      const host = String(firstValid.proxy_address).trim();
      const port = Number(firstValid.port);
      if (isSafeProxyHost(host) && Number.isInteger(port) && port >= 1 && port <= 65535) {
        return {
          proxy: {
            protocol: 'http',
            host,
            port,
            username: typeof firstValid.username === 'string' ? firstValid.username : undefined,
            password: typeof firstValid.password === 'string' ? firstValid.password : undefined,
            providerPreset: fallbackPreset,
            smtpCompatible: !isPresetSmtpBlocked(fallbackPreset),
            warning: isPresetSmtpBlocked(fallbackPreset)
              ? 'Webshare bloque définitivement les ports SMTP 25, 110, 465 et 587 (403). API valide pour vérification IP / HTTP uniquement.'
              : undefined,
          },
          exitIp: net.isIPv4(host) ? host : null,
          count: typeof record.count === 'number' ? record.count : record.results.length,
          country: typeof firstValid.country_code === 'string' ? firstValid.country_code : null,
        };
      }
    }
    return { proxy: null, exitIp: null, count: typeof record.count === 'number' ? record.count : 0 };
  }

  const rawHost =
    (typeof record.host === 'string' && record.host) ||
    (typeof record.proxyHost === 'string' && record.proxyHost) ||
    (typeof record.proxy_address === 'string' && record.proxy_address) ||
    '';
  const rawPort = Number(record.port ?? record.proxyPort ?? 0);
  const rawProto = String(record.protocol ?? record.mode ?? 'socks5').toLowerCase();
  const protocol: 'socks5' | 'http' | 'https' =
    rawProto === 'http' ? 'http' : rawProto === 'https' ? 'https' : 'socks5';
  const exitIp =
    (typeof record.exitIp === 'string' && net.isIP(record.exitIp) ? record.exitIp : null) ||
    (typeof record.ip === 'string' && net.isIP(record.ip) ? record.ip : null) ||
    (typeof record.exit_ip === 'string' && net.isIP(record.exit_ip) ? record.exit_ip : null);

  if (rawHost && isSafeProxyHost(rawHost) && Number.isInteger(rawPort) && rawPort >= 1 && rawPort <= 65535) {
    return {
      proxy: {
        protocol,
        host: rawHost.trim(),
        port: rawPort,
        username: typeof record.username === 'string' ? record.username : undefined,
        password: typeof record.password === 'string' ? record.password : undefined,
        providerPreset: fallbackPreset,
        smtpCompatible: !isPresetSmtpBlocked(fallbackPreset),
      },
      exitIp,
      country: typeof record.country === 'string' ? record.country : null,
    };
  }

  return {
    proxy: null,
    exitIp,
    country: typeof record.country === 'string' ? record.country : null,
  };
}

export function openSocks5Tunnel({
  proxyHost,
  proxyPort,
  username,
  password,
  targetHost,
  targetPort,
  timeoutMs = 10_000,
}: {
  proxyHost: string;
  proxyPort: number;
  username?: string;
  password?: string;
  targetHost: string;
  targetPort: number;
  timeoutMs?: number;
}): Promise<net.Socket> {
  if (!isSafeProxyHost(proxyHost)) {
    return Promise.reject(new Error('Adresse du proxy SOCKS5 invalide ou privée (bloquée).'));
  }
  const hasAuth = Boolean(username && password !== undefined);
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: proxyHost.trim(), port: proxyPort });
    let stage: 'greeting' | 'auth' | 'connect' | 'done' = 'greeting';
    let buffer = Buffer.alloc(0);
    let settled = false;

    const cleanup = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
      if (err) {
        try { socket.destroy(); } catch { /* noop */ }
        reject(err);
      }
    };

    const timer = setTimeout(() => cleanup(new Error('Délai dépassé lors de la connexion au proxy SOCKS5.')), timeoutMs);
    const onError = (err: Error) => cleanup(new Error(`Erreur proxy SOCKS5 : ${err.message}`));
    const onClose = () => {
      if (stage !== 'done') cleanup(new Error('Le proxy SOCKS5 a fermé la connexion avant la fin du tunnel.'));
    };

    const sendConnect = () => {
      const domainBuf = Buffer.from(targetHost.trim(), 'utf8');
      if (domainBuf.length > 255) {
        cleanup(new Error('Nom d’hôte cible trop long pour SOCKS5.'));
        return;
      }
      const req = Buffer.alloc(7 + domainBuf.length);
      req[0] = 0x05;
      req[1] = 0x01;
      req[2] = 0x00;
      req[3] = 0x03;
      req[4] = domainBuf.length;
      domainBuf.copy(req, 5);
      req.writeUInt16BE(targetPort, 5 + domainBuf.length);
      stage = 'connect';
      socket.write(req);
    };

    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (stage === 'greeting') {
        if (buffer.length < 2) return;
        const ver = buffer[0];
        const method = buffer[1];
        buffer = buffer.subarray(2);
        if (ver !== 0x05) return cleanup(new Error('Réponse SOCKS5 invalide du proxy.'));
        if (method === 0x00) {
          sendConnect();
          return;
        }
        if (method === 0x02 && hasAuth) {
          const uBuf = Buffer.from(username ?? '', 'utf8');
          const pBuf = Buffer.from(password ?? '', 'utf8');
          if (uBuf.length > 255 || pBuf.length > 255) {
            return cleanup(new Error('Identifiants SOCKS5 trop longs (max 255 octets).'));
          }
          const authReq = Buffer.alloc(3 + uBuf.length + pBuf.length);
          authReq[0] = 0x01;
          authReq[1] = uBuf.length;
          uBuf.copy(authReq, 2);
          authReq[2 + uBuf.length] = pBuf.length;
          pBuf.copy(authReq, 3 + uBuf.length);
          stage = 'auth';
          socket.write(authReq);
          return;
        }
        return cleanup(new Error('Le proxy SOCKS5 refuse la méthode d’authentification fournie.'));
      }

      if (stage === 'auth') {
        if (buffer.length < 2) return;
        const status = buffer[1];
        buffer = buffer.subarray(2);
        if (status !== 0x00) {
          return cleanup(new Error('Authentification SOCKS5 refusée (identifiant ou mot de passe incorrect).'));
        }
        sendConnect();
        return;
      }

      if (stage === 'connect') {
        if (buffer.length < 4) return;
        const ver = buffer[0];
        const rep = buffer[1];
        const atyp = buffer[3];
        if (ver !== 0x05) return cleanup(new Error('Réponse CONNECT SOCKS5 invalide.'));
        if (rep !== 0x00) {
          const reasons: Record<number, string> = {
            1: 'échec général du serveur proxy',
            2: 'connexion interdite par les règles du proxy (port bloqué)',
            3: 'réseau inaccessible',
            4: 'hôte cible inaccessible',
            5: 'connexion refusée par la cible',
            7: 'commande non supportée',
          };
          return cleanup(new Error(`Tunnel SOCKS5 refusé (${reasons[rep] || `code ${rep}`}).`));
        }
        let needed = 0;
        if (atyp === 0x01) needed = 4 + 4 + 2;
        else if (atyp === 0x04) needed = 4 + 16 + 2;
        else if (atyp === 0x03) {
          if (buffer.length < 5) return;
          needed = 5 + buffer[4] + 2;
        } else {
          return cleanup(new Error('Type d’adresse SOCKS5 non supporté.'));
        }
        if (buffer.length < needed) return;
        const leftover = buffer.subarray(needed);
        stage = 'done';
        cleanup();
        if (leftover.length > 0) socket.unshift(leftover);
        resolve(socket);
      }
    };

    socket.on('connect', () => {
      const methods = hasAuth ? Buffer.from([0x05, 0x02, 0x00, 0x02]) : Buffer.from([0x05, 0x01, 0x00]);
      socket.write(methods);
    });
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

export function openHttpConnectTunnel({
  proxyHost,
  proxyPort,
  protocol = 'http',
  username,
  password,
  targetHost,
  targetPort,
  timeoutMs = 10_000,
}: {
  proxyHost: string;
  proxyPort: number;
  protocol?: 'http' | 'https';
  username?: string;
  password?: string;
  targetHost: string;
  targetPort: number;
  timeoutMs?: number;
}): Promise<net.Socket> {
  if (!isSafeProxyHost(proxyHost)) {
    return Promise.reject(new Error('Adresse du proxy HTTP invalide ou privée (bloquée).'));
  }
  return new Promise((resolve, reject) => {
    const cleanProxyHost = proxyHost.trim();
    const socket =
      protocol === 'https'
        ? tls.connect({ host: cleanProxyHost, port: proxyPort, servername: net.isIP(cleanProxyHost) ? undefined : cleanProxyHost })
        : net.connect({ host: cleanProxyHost, port: proxyPort });
    let buffer = Buffer.alloc(0);
    let settled = false;

    const cleanup = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
      if (err) {
        try { socket.destroy(); } catch { /* noop */ }
        reject(err);
      }
    };

    const timer = setTimeout(() => cleanup(new Error('Délai dépassé lors de la connexion au proxy HTTP.')), timeoutMs);
    const onError = (err: Error) => cleanup(new Error(`Erreur proxy HTTP : ${err.message}`));
    const onClose = () => cleanup(new Error('Le proxy HTTP a fermé la connexion avant d’établir le tunnel.'));

    const onConnected = () => {
      const target = `${targetHost.trim()}:${targetPort}`;
      const headers = [`CONNECT ${target} HTTP/1.1`, `Host: ${target}`, 'Proxy-Connection: keep-alive'];
      if (username !== undefined && (username || password)) {
        const token = Buffer.from(`${username}:${password ?? ''}`, 'utf8').toString('base64');
        headers.push(`Proxy-Authorization: Basic ${token}`);
      }
      socket.write(`${headers.join('\r\n')}\r\n\r\n`);
    };

    const onData = (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const headerEnd = buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) {
        if (buffer.length > 16_384) cleanup(new Error('En-tête proxy HTTP trop volumineux.'));
        return;
      }
      const headerText = buffer.subarray(0, headerEnd).toString('latin1');
      const statusLine = headerText.split('\r\n')[0] || '';
      const match = /^HTTP\/\d\.\d\s+(\d{3})/i.exec(statusLine);
      const code = match ? Number(match[1]) : 0;
      if (code !== 200) {
        if (code === 407) return cleanup(new Error('Authentification proxy HTTP refusée (407).'));
        if (code === 403) return cleanup(new Error('Le proxy HTTP bloque ce port ou cette destination (403 — ports SMTP souvent bloqués).'));
        return cleanup(new Error(`Tunnel HTTP CONNECT refusé (${statusLine || 'réponse invalide'}).`));
      }
      const leftover = buffer.subarray(headerEnd + 4);
      cleanup();
      if (leftover.length > 0) socket.unshift(leftover);
      resolve(socket);
    };

    socket.once(protocol === 'https' ? 'secureConnect' : 'connect', onConnected);
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

export function openTunneledSocket(
  proxy: ResolvedProxyTarget,
  targetHost: string,
  targetPort: number,
  timeoutMs = 10_000,
): Promise<net.Socket> {
  if (proxy.protocol === 'socks5') {
    return openSocks5Tunnel({
      proxyHost: proxy.host,
      proxyPort: proxy.port,
      username: proxy.username,
      password: proxy.password,
      targetHost,
      targetPort,
      timeoutMs,
    });
  }
  return openHttpConnectTunnel({
    proxyHost: proxy.host,
    proxyPort: proxy.port,
    protocol: proxy.protocol,
    username: proxy.username,
    password: proxy.password,
    targetHost,
    targetPort,
    timeoutMs,
  });
}

export async function fetchExitIpThroughProxy(
  proxy: ResolvedProxyTarget,
  timeoutMs = 10_000,
): Promise<{ ip: string; latencyMs: number }> {
  const startedAt = Date.now();
  const rawSocket = await openTunneledSocket(proxy, 'api.ipify.org', 443, timeoutMs);
  return new Promise((resolve, reject) => {
    let settled = false;
    const tlsSocket = tls.connect({ socket: rawSocket, servername: 'api.ipify.org' });
    let data = '';

    const finish = (err?: Error, ip?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { tlsSocket.destroy(); } catch { /* noop */ }
      try { rawSocket.destroy(); } catch { /* noop */ }
      if (err) reject(err);
      else resolve({ ip: ip ?? '', latencyMs: Math.max(1, Date.now() - startedAt) });
    };

    const timer = setTimeout(() => finish(new Error('Délai dépassé lors de la lecture de l’IP de sortie via proxy.')), timeoutMs);
    tlsSocket.on('error', (err) => finish(new Error(`Erreur TLS via proxy : ${err.message}`)));
    tlsSocket.once('secureConnect', () => {
      tlsSocket.write('GET /?format=json HTTP/1.1\r\nHost: api.ipify.org\r\nUser-Agent: Assurialis-Mail/1.0\r\nConnection: close\r\n\r\n');
    });
    tlsSocket.on('data', (chunk) => {
      data += chunk.toString('utf8');
      if (data.length > 16_384) finish(new Error('Réponse IP trop volumineuse.'));
    });
    tlsSocket.on('end', () => {
      const idx = data.indexOf('\r\n\r\n');
      const body = idx >= 0 ? data.slice(idx + 4) : data;
      try {
        const json = JSON.parse(body.trim()) as { ip?: unknown };
        if (typeof json.ip === 'string' && net.isIP(json.ip)) {
          return finish(undefined, json.ip);
        }
      } catch {
        const match = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(body);
        if (match && net.isIPv4(match[1])) return finish(undefined, match[1]);
      }
      finish(new Error('Impossible de lire l’adresse IP retournée à travers le proxy.'));
    });
  });
}

export async function verifyVpnCandidate({
  providerPreset,
  mode,
  apiEndpoint,
  apiToken,
  proxyHost,
  proxyPort,
  proxyUsername,
  proxyPassword,
  timeoutMs = 10_000,
}: {
  providerPreset: string;
  mode: VpnMode;
  apiEndpoint?: string | null;
  apiToken?: string | null;
  proxyHost?: string | null;
  proxyPort?: number | null;
  proxyUsername?: string | null;
  proxyPassword?: string | null;
  timeoutMs?: number;
}): Promise<{
  exitIp: string | null;
  latencyMs: number;
  resolvedProxy: ResolvedProxyTarget | null;
  smtpCompatible: boolean;
  warning: string | null;
  message: string;
}> {
  const startedAt = Date.now();
  const preset = getPresetByKey(providerPreset);

  if (mode === 'api_token') {
    const endpoint =
      (apiEndpoint && apiEndpoint.trim()) ||
      preset?.defaultApiEndpoint ||
      '';
    const token = apiToken?.trim() || '';

    if (!endpoint) {
      throw new Error('URL d’API VPN/Proxy requise (ex. endpoint Webshare ou votre passerelle HTTPS).');
    }
    if (!isSafeApiEndpoint(endpoint)) {
      throw new Error('URL d’API invalide : HTTPS obligatoire et hôte public uniquement.');
    }
    if (!token || token.length < 4) {
      throw new Error('Clé API / Token requis (min. 4 caractères).');
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: providerPreset === 'webshare' ? `Token ${token}` : `Bearer ${token}`,
    };

    const res = await fetch(endpoint, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error(`Clé API / Token refusé par le fournisseur (HTTP ${res.status}). Vérifiez vos droits d’accès.`);
    }
    if (!res.ok) {
      throw new Error(`L’API VPN/Proxy a répondu HTTP ${res.status}. Vérifiez l’endpoint et le token.`);
    }

    const json = (await res.json().catch(() => null)) as unknown;
    const extracted = extractProxyFromApiJson(json, providerPreset);
    let exitIp = extracted.exitIp;
    let latencyMs = Math.max(1, Date.now() - startedAt);
    let warning: string | null = extracted.proxy?.warning ?? null;

    if (extracted.proxy) {
      try {
        const ipCheck = await fetchExitIpThroughProxy(extracted.proxy, Math.min(8000, timeoutMs));
        exitIp = ipCheck.ip;
        latencyMs = Math.max(latencyMs, ipCheck.latencyMs);
      } catch (ipErr) {
        warning =
          (warning ? `${warning} ` : '') +
          `Token valide mais test de sortie IP non concluant : ${ipErr instanceof Error ? ipErr.message : 'erreur proxy'}.`;
      }
    }

    const smtpBlocked = isPresetSmtpBlocked(providerPreset);
    const countrySuffix = extracted.country ? ` (${extracted.country})` : '';
    const countSuffix = typeof extracted.count === 'number' ? ` · ${extracted.count} proxy(s) disponible(s)` : '';

    return {
      exitIp,
      latencyMs,
      resolvedProxy: extracted.proxy,
      smtpCompatible: !smtpBlocked && Boolean(extracted.proxy),
      warning,
      message: exitIp
        ? `Token vérifié en ${latencyMs} ms · IP de sortie : ${exitIp}${countrySuffix}${countSuffix}.`
        : `Token vérifié en ${latencyMs} ms${countSuffix}.`,
    };
  }

  const host = proxyHost?.trim() || '';
  const port = Number(proxyPort || 0);
  if (!host || !isSafeProxyHost(host)) {
    throw new Error('Hôte proxy invalide ou privé (entrez un domaine ou une IPv4 publique).');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Port proxy invalide (1–65535).');
  }

  const smtpBlocked = isPresetSmtpBlocked(providerPreset);
  const resolvedProxy: ResolvedProxyTarget = {
    protocol: mode,
    host,
    port,
    username: proxyUsername?.trim() || undefined,
    password: proxyPassword || undefined,
    providerPreset,
    smtpCompatible: !smtpBlocked,
    warning: smtpBlocked
      ? `${preset?.name || providerPreset} bloque les ports SMTP 25/465/587. Tunnel HTTP/IP opérationnel uniquement.`
      : undefined,
  };

  const ipRes = await fetchExitIpThroughProxy(resolvedProxy, timeoutMs);
  return {
    exitIp: ipRes.ip,
    latencyMs: ipRes.latencyMs,
    resolvedProxy,
    smtpCompatible: !smtpBlocked,
    warning: resolvedProxy.warning ?? null,
    message: `Tunnel ${mode.toUpperCase()} actif en ${ipRes.latencyMs} ms · IP de sortie : ${ipRes.ip}.`,
  };
}
