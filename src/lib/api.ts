import { NextResponse } from 'next/server';
import { auth } from '@/auth';

export async function requireUser() {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  return { id, email: session?.user?.email ?? '' };
}

export function unauthorized() {
  return NextResponse.json({ error: 'Session expirée. Veuillez vous reconnecter.' }, { status: 401 });
}

export function errorResponse(error: unknown, fallback = 'Une erreur est survenue.') {
  const message = error instanceof Error ? error.message : fallback;
  return NextResponse.json({ error: message || fallback }, { status: 400 });
}
