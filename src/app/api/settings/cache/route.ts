import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { requireUser, unauthorized } from '@/lib/api';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const APP_PATHS = [
  '/',
  '/dashboard',
  '/contacts',
  '/contacts/import',
  '/campaigns',
  '/templates',
  '/spam-checker',
  '/analytics',
  '/settings',
];

export async function POST() {
  const user = await requireUser();
  if (!user) return unauthorized();

  revalidatePath('/', 'layout');
  for (const route of APP_PATHS) {
    revalidatePath(route);
  }

  await prisma.activityLog
    .create({
      data: {
        actor: user.email,
        action: 'settings.cache_cleared',
        entity: 'SystemCache',
        entityId: 'global',
      },
    })
    .catch(() => {});

  return NextResponse.json(
    {
      ok: true,
      clearedAt: new Date().toISOString(),
      paths: APP_PATHS,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
