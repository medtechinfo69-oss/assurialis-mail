import { NextResponse } from 'next/server';
import { verifyQStashRequest } from '@/lib/qstash';
import { prepareImport, failImport } from '@/lib/import/worker';

export const runtime = 'nodejs';
export const maxDuration = 60;
const path = '/api/jobs/import/prepare';

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!await verifyQStashRequest(request, rawBody, path)) return NextResponse.json({ error: 'Signature de tâche invalide.' }, { status: 401 });
  let body: { jobId?: string };
  try { body = JSON.parse(rawBody); } catch { return NextResponse.json({ error: 'Corps invalide.' }, { status: 400 }); }
  if (!body.jobId) return NextResponse.json({ error: 'jobId requis.' }, { status: 400 });
  try {
    await prepareImport(body.jobId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Erreur pendant la préparation de l’import.';
    console.error('Import preparation failed:', message);
    // Permanent parser / file errors are surfaced to the UI. Storage and network errors remain 5xx for QStash retries.
    const permanent = /Format non pris en charge|CSV illisible|aucune feuille|fichier chiffré incomplet|Contenu de lot invalide|consentement requis/i.test(message);
    if (permanent) {
      await failImport(body.jobId, message);
      return NextResponse.json({ ok: false, error: message });
    }
    return NextResponse.json({ error: 'Préparation temporairement impossible.' }, { status: 500 });
  }
}
