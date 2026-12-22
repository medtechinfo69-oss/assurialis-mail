import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse('Not found', { status: 404 });
  const path = `campaign-assets/${id}`;
  const asset = await prisma.uploadedAsset.findUnique({ where: { path }, select: { contentType: true } });
  if (!asset || !asset.contentType.startsWith('image/')) return new NextResponse('Not found', { status: 404 });
  const part = await prisma.importBlobPart.findFirst({ where: { path, partIndex: 0 }, select: { data: true } });
  if (!part) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(part.data, { headers: { 'Content-Type': asset.contentType, 'Content-Length': String(part.data.byteLength), 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
}
