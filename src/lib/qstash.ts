import { Client, Receiver } from '@upstash/qstash';

const qstashToken = process.env.QSTASH_TOKEN;
const client = qstashToken ? new Client({ token: qstashToken }) : null;

function appOrigin() {
  return (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
}

export async function enqueueImport(path: '/api/jobs/import/prepare' | '/api/jobs/import/chunk', body: Record<string, unknown>) {
  const url = `${appOrigin()}${path}`;
  if (client) {
    return client.publishJSON({ url, body, retries: 4 });
  }
  if (process.env.NODE_ENV === 'development') {
    // Local development fallback still dispatches over HTTP; no in-memory queue or local file storage.
    void fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch((error) => console.error('Local import dispatch failed:', error));
    return { messageId: `local-${Date.now()}` };
  }
  throw new Error('QSTASH_TOKEN est requis pour lancer les imports en production.');
}

export async function verifyQStashRequest(request: Request, rawBody: string, expectedPath: string) {
  if (process.env.NODE_ENV !== 'production' && !process.env.QSTASH_CURRENT_SIGNING_KEY) return true;
  const signature = request.headers.get('upstash-signature');
  if (!signature || !process.env.QSTASH_CURRENT_SIGNING_KEY || !process.env.QSTASH_NEXT_SIGNING_KEY) return false;
  const receiver = new Receiver({
    currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY,
    devMode: false,
  });
  try {
    await receiver.verify({
      signature,
      body: rawBody,
      url: `${appOrigin()}${expectedPath}`,
    });
    return true;
  } catch (error) {
    console.warn('Invalid QStash signature', error instanceof Error ? error.message : error);
    return false;
  }
}
