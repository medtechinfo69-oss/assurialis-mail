import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { verifyMailWebhookSignature } from '@/lib/campaign-security';
import { getImportStorageMode, splitBufferIntoParts } from '@/lib/import/storage';
import { getEnvSmtpStatus } from '@/lib/email/smtp-accounts';

const ORIG_WEBHOOK = process.env.MAIL_WEBHOOK_SECRET;
const ORIG_BLOB = process.env.BLOB_READ_WRITE_TOKEN;

afterEach(() => {
  if (ORIG_WEBHOOK === undefined) delete process.env.MAIL_WEBHOOK_SECRET;
  else process.env.MAIL_WEBHOOK_SECRET = ORIG_WEBHOOK;
  if (ORIG_BLOB === undefined) delete process.env.BLOB_READ_WRITE_TOKEN;
  else process.env.BLOB_READ_WRITE_TOKEN = ORIG_BLOB;
});

describe('Webhook rebonds & Stockage imports chiffré', () => {
  it('splits encrypted buffers into deterministic lossless parts', () => {
    const empty = splitBufferIntoParts(Buffer.alloc(0), 10);
    expect(empty.length).toBe(1);
    expect(empty[0]!.length).toBe(0);

    const payload = Buffer.from('assurialis-encrypted-payload-0123456789');
    const parts = splitBufferIntoParts(payload, 8);
    expect(parts.length).toBe(Math.ceil(payload.length / 8));
    expect(Buffer.concat(parts).equals(payload)).toBe(true);
  });

  it('defaults to postgres-encrypted storage without BLOB_READ_WRITE_TOKEN and switches to vercel-blob when set', () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(getImportStorageMode()).toBe('postgres-encrypted');
    expect(getEnvSmtpStatus().blobConfigured).toBe(true);
    expect(getEnvSmtpStatus().storageMode).toBe('postgres-encrypted');

    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_test_token';
    expect(getImportStorageMode()).toBe('vercel-blob');
    expect(getEnvSmtpStatus().storageMode).toBe('vercel-blob');
  });

  it('verifies HMAC-SHA256 webhook signatures and rejects forged or stale requests', () => {
    const secret = 'a'.repeat(64);
    process.env.MAIL_WEBHOOK_SECRET = secret;
    expect(getEnvSmtpStatus().webhookConfigured).toBe(true);

    const now = 1_797_400_000_000;
    const timestamp = String(Math.floor(now / 1000));
    const rawBody = JSON.stringify({ id: 'evt-1', type: 'bounce' });
    const sig = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;

    expect(verifyMailWebhookSignature({ rawBody, timestamp, signature: sig, now })).toBe(true);
    expect(verifyMailWebhookSignature({ rawBody, timestamp, signature: `sha256=${'b'.repeat(64)}`, now })).toBe(false);
    expect(verifyMailWebhookSignature({ rawBody, timestamp: String(Number(timestamp) - 600), signature: sig, now })).toBe(false);
  });
});
