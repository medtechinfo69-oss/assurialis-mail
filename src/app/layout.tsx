import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Toaster } from 'sonner';

export const metadata: Metadata = {
  title: { default: 'Assurialis | L’assurance en toute confiance', template: '%s · Assurialis' },
  description: 'Plateforme privée de relation client et de campagnes e-mail Assurialis.',
  robots: { index: false, follow: false, nocache: true },
  icons: { icon: [{ url: '/favicon.png', type: 'image/png' }, { url: '/favicon.svg', type: 'image/svg+xml' }], shortcut: '/favicon.png', apple: '/favicon.png' },
  applicationName: 'Assurialis',
};

export const viewport: Viewport = {
  themeColor: '#0B2A5B',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>{children}<Toaster position="top-right" richColors closeButton /></body>
    </html>
  );
}
