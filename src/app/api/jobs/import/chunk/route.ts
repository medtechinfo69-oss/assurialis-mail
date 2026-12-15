import { NextResponse } from 'next/server';
import { verifyQStashRequest } from '@/lib/qstash';
import { processImportChunk } from '@/lib/import/worker';

export const runtime = 'nodejs';
export const maxDuration = 60;
const path = '/api/jobs/import/chunk';

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!await verifyQStashRequest(request, rawBody, path)) return NextResponse.json({ error: 'Signature de tâche invalide.' }, { status: 401 });
  let body: { jobId?: string; chunkIndex?: number };
  try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: 'Corps invalide.' }, { status: 400 }); }
  if (!body.jobId || !Number.isInteger(body.chunkIndex) || (body.chunkIndex ?? -1) < 0) return NextResponse.json({ error: 'jobId et chunkIndex requis.' }, { status: 400 });
  try {
    await processImportChunk(body.jobId, body.chunkIndex!);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Import chunk failed:', error);
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Erreur pendant le traitement.' }, { status: 500 });
  }
}
