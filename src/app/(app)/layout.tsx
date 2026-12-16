import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { AppShell } from '@/components/layout/app-shell';
import { LiveProvider } from '@/components/live/live-provider';

export default async function PrivateLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  const dbUser = await prisma.user
    .findUnique({ where: { id: session.user.id }, select: { email: true, name: true } })
    .catch(() => null);
  const userEmail = dbUser?.email ?? session.user.email ?? 'admin@assurialis.fr';
  const userName = dbUser?.name?.trim() || session.user.name?.trim() || null;

  return (
    <LiveProvider>
      <AppShell userEmail={userEmail} userName={userName}>{children}</AppShell>
    </LiveProvider>
  );
}
