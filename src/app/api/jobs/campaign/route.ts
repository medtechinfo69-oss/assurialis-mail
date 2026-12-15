import { NextResponse } from 'next/server';
import { z } from 'zod';
import { verifyQStashRequest } from '@/lib/qstash';
import { processCampaignJob } from '@/lib/campaign-worker';

export const runtime = 'nodejs';
export const maxDuration = 60;
const path = '/api/jobs/campaign';
const jobSchema = z.object({ jobId: z.string().min(1).max(128) }).strict();

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!await verifyQStashRequest(request, rawBody, path)) return NextResponse.json({ error: 'Signature de tâche invalide.' }, { status: 401 });
  let raw: unknown;
  try { raw = JSON.parse(rawBody); } catch { return NextResponse.json({ error: 'Corps invalide.' }, { status: 400 }); }
  const parsed = jobSchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'jobId requis.' }, { status: 400 });
  try {
    const result = await processCampaignJob(parsed.data.jobId);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Campaign worker failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Le job de campagne sera retenté.' }, { status: 500 });
  }
}
