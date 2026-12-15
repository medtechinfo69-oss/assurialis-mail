import type { Metadata } from 'next';
import { VerifySenderClient } from '@/components/domains/verify-sender-client';

export const metadata: Metadata = {
  title: 'Confirmation de l’expéditeur',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
};

export default function VerifySenderPage() {
  return <VerifySenderClient />;
}
