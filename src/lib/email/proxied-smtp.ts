import net from 'node:net';
import tls from 'node:tls';
import { openTunneledSocket, type ResolvedProxyTarget } from '@/lib/network/vpn-proxy';

type SmtpReply = { code: number; lines: string[]; raw: string };

class SmtpLineReader {
  private socket: net.Socket | tls.TLSSocket;
  private buffer = '';
  private lines: string[] = [];
  private waiter: { resolve: (r: SmtpReply) => void; reject: (e: Error) => void } | null = null;
  private closedError: Error | null = null;
  private readonly onDataBound: (chunk: Buffer) => void;
  private readonly onErrorBound: (err: Error) => void;
  private readonly onCloseBound: () => void;

  constructor(socket: net.Socket | tls.TLSSocket) {
    this.socket = socket;
    this.onDataBound = (chunk) => this.handleData(chunk);
    this.onErrorBound = (err) => this.fail(err);
    this.onCloseBound = () => this.fail(Object.assign(new Error('connection closed'), { code: 8 }));
    this.attach();
  }

  private attach() {
    this.socket.on('data', this.onDataBound);
    this.socket.on('error', this.onErrorBound);
    this.socket.on('close', this.onCloseBound);
  }

  detach() {
    this.socket.removeListener('data', this.onDataBound);
    this.socket.removeListener('error', this.onErrorBound);
    this.socket.removeListener('close', this.onCloseBound);
  }

  private fail(err: Error) {
    this.closedError = err;
    if (this.waiter) {
      const w = this.waiter;
      this.waiter = null;
      w.reject(err);
    }
  }

  private handleData(chunk: Buffer) {
    this.buffer += chunk.toString('utf8');
    let idx: number;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      this.lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const code = Number(line.slice(0, 3));
        const collected = this.lines;
        this.lines = [];
        if (this.waiter) {
          const w = this.waiter;
          this.waiter = null;
          w.resolve({ code, lines: collected, raw: collected.join('\n') });
        }
      }
    }
  }

  readReply(timeoutMs: number): Promise<SmtpReply> {
    if (this.closedError) return Promise.reject(this.closedError);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.waiter) {
          this.waiter = null;
          reject(Object.assign(new Error('timeout'), { code: 4 }));
        }
      }, timeoutMs);
      this.waiter = {
        resolve: (r) => {
          clearTimeout(timer);
          resolve(r);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      };
    });
  }

  async command(cmd: string, expectedCodes: number[], timeoutMs: number): Promise<SmtpReply> {
    this.socket.write(`${cmd}\r\n`);
    const reply = await this.readReply(timeoutMs);
    if (!expectedCodes.includes(reply.code)) {
      const isAuthErr = reply.code === 535 || reply.code === 534 || reply.code === 530;
      throw Object.assign(new Error(reply.raw || `SMTP error ${reply.code}`), {
        code: isAuthErr ? 3 : undefined,
        responseCode: reply.code,
      });
    }
    return reply;
  }
}

export function dotStuffMime(mime: string): string {
  const normalized = mime.replace(/\r?\n/g, '\r\n');
  return normalized.replace(/(^|\r\n)\./g, '$1..');
}

function upgradeToTls(rawSocket: net.Socket, servername: string, timeoutMs: number): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const tlsSock = tls.connect({
      socket: rawSocket,
      servername: net.isIP(servername) ? undefined : servername,
    });
    const timer = setTimeout(() => {
      tlsSock.destroy();
      reject(Object.assign(new Error('timeout TLS'), { code: 4 }));
    }, timeoutMs);
    tlsSock.once('secureConnect', () => {
      clearTimeout(timer);
      resolve(tlsSock);
    });
    tlsSock.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function openAuthenticatedSmtpSession({
  host,
  port,
  username,
  password,
  proxy,
  timeoutMs = 10_000,
}: {
  host: string;
  port: number;
  username: string;
  password: string;
  proxy: ResolvedProxyTarget;
  timeoutMs?: number;
}): Promise<{ socket: net.Socket | tls.TLSSocket; reader: SmtpLineReader }> {
  const cleanHost = host.trim().toLowerCase();
  const rawSocket = await openTunneledSocket(proxy, cleanHost, port, timeoutMs);
  let activeSocket: net.Socket | tls.TLSSocket = rawSocket;
  if (port === 465) {
    activeSocket = await upgradeToTls(rawSocket, cleanHost, timeoutMs);
  }
  let reader = new SmtpLineReader(activeSocket);

  try {
    const greeting = await reader.readReply(timeoutMs);
    if (greeting.code !== 220) {
      throw Object.assign(new Error(greeting.raw || 'Bad SMTP greeting'), { responseCode: greeting.code });
    }
    let ehlo = await reader.command('EHLO assurialis-mail.local', [250], timeoutMs);
    const supportsStartTls = /STARTTLS/i.test(ehlo.raw);
    if (port !== 465 && supportsStartTls && activeSocket instanceof net.Socket) {
      await reader.command('STARTTLS', [220], timeoutMs);
      reader.detach();
      activeSocket = await upgradeToTls(activeSocket, cleanHost, timeoutMs);
      reader = new SmtpLineReader(activeSocket);
      ehlo = await reader.command('EHLO assurialis-mail.local', [250], timeoutMs);
    }

    const authPlainPayload = Buffer.from(`\0${username.trim()}\0${password}`, 'utf8').toString('base64');
    if (/AUTH\b.*PLAIN/i.test(ehlo.raw)) {
      await reader.command(`AUTH PLAIN ${authPlainPayload}`, [235], timeoutMs);
    } else if (/AUTH\b.*LOGIN/i.test(ehlo.raw)) {
      await reader.command('AUTH LOGIN', [334], timeoutMs);
      await reader.command(Buffer.from(username.trim(), 'utf8').toString('base64'), [334], timeoutMs);
      await reader.command(Buffer.from(password, 'utf8').toString('base64'), [235], timeoutMs);
    } else {
      await reader.command(`AUTH PLAIN ${authPlainPayload}`, [235], timeoutMs);
    }
    return { socket: activeSocket, reader };
  } catch (err) {
    reader.detach();
    try { activeSocket.destroy(); } catch { /* noop */ }
    throw err;
  }
}

export async function verifySmtpOverProxy({
  host,
  port,
  username,
  password,
  proxy,
  timeoutMs = 10_000,
}: {
  host: string;
  port: number;
  username: string;
  password: string;
  proxy: ResolvedProxyTarget;
  timeoutMs?: number;
}): Promise<{ latencyMs: number; tls: boolean }> {
  const startedAt = Date.now();
  const session = await openAuthenticatedSmtpSession({ host, port, username, password, proxy, timeoutMs });
  try {
    await session.reader.command('QUIT', [221], Math.min(3000, timeoutMs)).catch(() => undefined);
  } finally {
    session.reader.detach();
    try { session.socket.destroy(); } catch { /* noop */ }
  }
  return { latencyMs: Math.max(1, Date.now() - startedAt), tls: true };
}

export async function sendMimeOverProxy({
  host,
  port,
  username,
  password,
  fromEmail,
  to,
  rawMime,
  proxy,
  timeoutMs = 12_000,
}: {
  host: string;
  port: number;
  username: string;
  password: string;
  fromEmail: string;
  to: string;
  rawMime: string;
  proxy: ResolvedProxyTarget;
  timeoutMs?: number;
}): Promise<void> {
  const session = await openAuthenticatedSmtpSession({ host, port, username, password, proxy, timeoutMs });
  try {
    await session.reader.command(`MAIL FROM:<${fromEmail.trim()}>`, [250], timeoutMs);
    await session.reader.command(`RCPT TO:<${to.trim()}>`, [250, 251], timeoutMs);
    await session.reader.command('DATA', [354], timeoutMs);
    const stuffed = dotStuffMime(rawMime);
    session.socket.write(`${stuffed}\r\n.\r\n`);
    const dataReply = await session.reader.readReply(timeoutMs);
    if (dataReply.code !== 250) {
      throw Object.assign(new Error(dataReply.raw || `DATA rejected (${dataReply.code})`), {
        responseCode: dataReply.code,
      });
    }
    await session.reader.command('QUIT', [221], Math.min(3000, timeoutMs)).catch(() => undefined);
  } finally {
    session.reader.detach();
    try { session.socket.destroy(); } catch { /* noop */ }
  }
}
