import type { Metadata, Viewport } from 'next';
import './globals.css';
import { Toaster } from 'sonner';
import { SpeedInsights } from '@vercel/speed-insights/next';

export const metadata: Metadata = {
  title: { default: 'Assurialis | L’assurance en toute confiance', template: '%s · Assurialis' },
  description: 'Plateforme privée de relation client et de campagnes e-mail Assurialis.',
  robots: { index: false, follow: false, nocache: true },
  icons: {
    icon: [{ url: '/favicon.png?v=2', type: 'image/png', sizes: '512x512' }],
    shortcut: '/favicon.png?v=2',
    apple: '/apple-icon.png?v=2',
  },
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
      <body>{children}<Toaster position="top-right" richColors closeButton /><SpeedInsights /></body>
    </html>
  );
}
