import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const SUPPORTED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

function matchesSignature(type: string, bytes: Buffer) {
  if (type === 'image/jpeg') return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (type === 'image/gif') return ['GIF87a', 'GIF89a'].includes(bytes.subarray(0, 6).toString('ascii'));
  if (type === 'image/webp') return bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}

export async function POST(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();
  try {
    const form = await request.formData();
    const file = form.get('image');
    if (!(file instanceof File) || !SUPPORTED.has(file.type) || file.size < 1 || file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: 'Choisissez une image JPG, PNG, WebP ou GIF de 2 Mo maximum.' }, { status: 422 });
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!matchesSignature(file.type, bytes)) return NextResponse.json({ error: 'Le fichier ne correspond pas à un format image autorisé.' }, { status: 422 });
    const id = randomUUID();
    const path = `campaign-assets/${id}`;
    const appUrl = (process.env.APP_URL || request.nextUrl.origin).replace(/\/$/, '');
    const url = `${appUrl}/api/campaign-assets/${id}`;
    await prisma.$transaction([
      prisma.uploadedAsset.create({ data: { path, url, ownerId: user.id, size: bytes.length, contentType: file.type } }),
      prisma.importBlobPart.create({ data: { path, partIndex: 0, ownerId: user.id, size: bytes.length, data: new Uint8Array(bytes) } }),
    ]);
    return NextResponse.json({ url, size: bytes.length, alt: file.name.replace(/\.[^.]+$/, '').slice(0, 240) });
  } catch {
    return NextResponse.json({ error: 'Impossible d’enregistrer cette image. Réessayez.' }, { status: 500 });
  }
}
