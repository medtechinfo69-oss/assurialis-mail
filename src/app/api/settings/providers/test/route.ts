import { NextRequest, NextResponse } from 'next/server';
import { Socket } from 'node:net';
import tls from 'node:tls';
import { z } from 'zod';
import { requireUser, unauthorized } from '@/lib/api';
import { prisma } from '@/lib/prisma';
const schema = z.object({ channel: z.enum(['EMAIL', 'SMS']), provider: z.enum(['smtp', 'ses', 'brevo', 'mailjet', 'twilio', 'vonage', 'http']) }).strict();
async function markStatus(channel: string, provider: string, status: string) {
  await prisma.messagingProvider.updateMany({ where: { channel, provider }, data: { status } }).catch(() => {});
}
function smtpProbe(host: string, port: number) {
  return new Promise<void>((resolve, reject) => {
    const socket: Socket = port === 465 ? tls.connect({ host, port, servername: host }) : new Socket();
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('Connexion SMTP expirée.')); }, 7000);
    socket.once('error', error => { clearTimeout(timer); reject(new Error(`Connexion impossible : ${error.message.slice(0, 160)}`)); });
    socket.once('connect', () => { if (port !== 465) socket.write('EHLO assurialis.local\r\n'); });
    socket.on('data', data => { if (/^220[ -]/m.test(data.toString())) { clearTimeout(timer); socket.end(); resolve(); } });
    if (port === 465) (socket as tls.TLSSocket).once('secureConnect', () => {});
    if (port !== 465) socket.connect(port, host);
  });
}
export async function POST(request: NextRequest) {
  const user = await requireUser(); if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Choix fournisseur invalide.' }, { status: 422 });
  try {
    const { channel, provider } = parsed.data;
    if (channel === 'EMAIL' && provider === 'smtp') {
      const account = await prisma.senderAccount.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' }, select: { host: true, port: true } });
      const host = process.env.SMTP_HOST?.trim() || account?.host; const port = Number(process.env.SMTP_PORT || account?.port);
      if (!host || !Number.isInteger(port)) throw new Error('SMTP_HOST/SMTP_PORT ou un compte SMTP actif sont requis.');
      await smtpProbe(host, port);
      await markStatus(channel, provider, 'CONFIGURED');
      return NextResponse.json({ ok: true, message: 'Bannière SMTP reçue. Cela vérifie la connexion réseau, pas l’authentification complète.' });
    }
    if (channel === 'SMS' && provider === 'twilio') {
      const sid = process.env.TWILIO_ACCOUNT_SID; const token = process.env.TWILIO_AUTH_TOKEN;
      if (!sid || !token) throw new Error('TWILIO_ACCOUNT_SID et TWILIO_AUTH_TOKEN manquants.');
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}.json`, { headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` }, signal: AbortSignal.timeout(8_000) });
      if (!r.ok) throw new Error(`Twilio refuse les identifiants (HTTP ${r.status}).`);
      await markStatus(channel, provider, 'CONFIGURED');
      return NextResponse.json({ ok: true, message: 'Authentification Twilio vérifiée.' });
    }
    if (channel === 'SMS' && provider === 'vonage') {
      const key = process.env.VONAGE_API_KEY; const secret = process.env.VONAGE_API_SECRET;
      if (!key || !secret) throw new Error('Identifiants Vonage manquants.');
      const r = await fetch(`https://rest.nexmo.com/account/get-balance?api_key=${encodeURIComponent(key)}&api_secret=${encodeURIComponent(secret)}`, { signal: AbortSignal.timeout(8_000) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || data.error) throw new Error('Vonage refuse les identifiants ou l’accès API.');
      await markStatus(channel, provider, 'CONFIGURED');
      return NextResponse.json({ ok: true, message: 'Authentification Vonage vérifiée.' });
    }
    if (channel === 'SMS' && provider === 'http') {
      const url = process.env.SMS_HTTP_STATUS_URL; const key = process.env.SMS_HTTP_API_KEY;
      if (!url || !key) throw new Error('SMS_HTTP_STATUS_URL et SMS_HTTP_API_KEY manquants.');
      const r = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8_000) });
      if (!r.ok) throw new Error(`Passerelle HTTP répond HTTP ${r.status}.`);
      await markStatus(channel, provider, 'CONFIGURED');
      return NextResponse.json({ ok: true, message: 'Passerelle HTTP accessible.' });
    }
    throw new Error('Test réseau non pris en charge pour cet adaptateur.');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Test de connexion échoué.';
    await markStatus(parsed.data.channel, parsed.data.provider, 'ERROR');
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
