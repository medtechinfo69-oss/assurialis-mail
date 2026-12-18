import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { decryptSecret } from '@/lib/security';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** List Twilio Content API resources without ever returning credentials to the browser. */
export async function GET() {
  const user = await requireUser();
  if (!user) return unauthorized();

  const config = await prisma.providerConfig.findFirst({
    where: { channel: 'sms', provider: 'twilio', isDefault: true, encryptedCredentials: { not: null } },
    select: { encryptedCredentials: true },
  });
  if (!config?.encryptedCredentials) {
    return NextResponse.json({ error: 'Enregistrez d’abord les identifiants Twilio SMS.' }, { status: 409 });
  }

  try {
    const credentials = JSON.parse(decryptSecret(config.encryptedCredentials)) as Record<string, string>;
    const sid = credentials.accountSid;
    const token = credentials.authToken;
    if (!sid || !token) return NextResponse.json({ error: 'Identifiants Twilio incomplets.' }, { status: 422 });

    const response = await fetch('https://content.twilio.com/v1/Content?PageSize=100', {
      headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000),
    });
    const payload = await response.json().catch(() => ({})) as {
      contents?: Array<{ sid?: string; friendly_name?: string; language?: string; types?: Record<string, unknown>; variables?: Record<string, string> }>;
      message?: string;
      code?: number;
    };
    if (!response.ok) {
      return NextResponse.json({ error: payload.message ?? 'Twilio n’a pas pu lister les modèles Content pour ce compte.', code: payload.code }, { status: response.status === 401 ? 401 : 502 });
    }
    const templates = (payload.contents ?? []).map((item) => ({
      sid: item.sid ?? '',
      name: item.friendly_name ?? item.sid ?? 'Modèle Twilio',
      language: item.language ?? '',
      types: item.types ?? {},
      variables: item.variables ?? {},
    })).filter((item) => item.sid);
    return NextResponse.json({ templates }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Échec de connexion à Twilio Content API.' }, { status: 502 });
  }
}
