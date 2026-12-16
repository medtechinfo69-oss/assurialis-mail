import { redirect } from 'next/navigation';
import { auth } from '@/auth';
import { AppShell } from '@/components/layout/app-shell';
import { LiveProvider } from '@/components/live/live-provider';

export default async function PrivateLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  return (
    <LiveProvider>
      <AppShell userEmail={session.user.email ?? 'admin@assurialis.fr'}>{children}</AppShell>
    </LiveProvider>
  );
}
