import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireUser, unauthorized } from '@/lib/api';
import { analyzeSmsRisk } from '@/lib/sms-analysis';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  message: z.string().max(1900),
  senderId: z.string().max(20),
});

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Message SMS ou Sender ID invalide.' }, { status: 422 });
  return NextResponse.json({ analysis: analyzeSmsRisk(parsed.data) });
}
