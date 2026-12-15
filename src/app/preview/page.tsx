import { notFound } from 'next/navigation';
import { AppShell } from '@/components/layout/app-shell';
import { DemoDashboard } from '@/components/layout/demo-dashboard';

export default function PreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <AppShell userEmail="aperçu@assurialis.fr"><DemoDashboard /></AppShell>;
}
