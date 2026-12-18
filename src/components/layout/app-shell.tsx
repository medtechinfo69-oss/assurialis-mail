'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useState } from 'react';
import {
  BarChart3, ChevronDown, CircleHelp, ContactRound, FileText, LayoutDashboard, MessageSquareText,
  LogOut, Menu, Settings2, ShieldCheck, X, Zap,
} from 'lucide-react';
import { cn, initials } from '@/lib/utils';

const navigation = [
  { label: 'Tableau de bord', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Contacts', href: '/contacts', icon: ContactRound },
  { label: 'Campagnes e-mail', href: '/campaigns', icon: FileText },
  { label: 'SMS', href: '/sms', icon: MessageSquareText },
  { label: 'Modèles', href: '/templates', icon: FileText },
  { label: 'Automatisations', href: '/automations', icon: Zap, badge: 'Bientôt' },
  { label: 'Analyses', href: '/analytics', icon: BarChart3 },
  { label: 'Domaines & expéditeurs', href: '/domains', icon: ShieldCheck },
];

export function AppShell({ children, userEmail }: { children: React.ReactNode; userEmail: string }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const active = navigation.find((item) => pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href)));
  const displayName = userEmail.split('@')[0]?.replace(/[._-]+/g, ' ') || 'Administrateur';
  const sideContent = (
    <>
      <Link href="/dashboard" className="sidebar-brand" aria-label="Assurialis — tableau de bord" onClick={() => setMobileOpen(false)}>
        <Image src="/assurialis-logo.jpg" alt="Assurialis — L’assurance en toute confiance" width={270} height={180} priority />
      </Link>
      <div className="sidebar-workspace">
        <span className="workspace-avatar">A</span>
        <span className="workspace-text"><strong>Assurialis</strong><small>Espace marketing</small></span>
        <ChevronDown size={14} className="workspace-chevron" />
      </div>
      <div className="nav-caption">ESPACE DE TRAVAIL</div>
      <nav className="sidebar-nav" aria-label="Navigation principale">
        {navigation.map((item) => {
          const Icon = item.icon;
          const isActive = active?.href === item.href;
          return (
            <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className={cn('nav-link', isActive && 'nav-link-active')}>
              <Icon size={18} strokeWidth={isActive ? 2.2 : 1.8} />
              <span>{item.label}</span>
              {item.badge && <span className="nav-soon">{item.badge}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="sidebar-spacer" />
      <div className="nav-caption nav-caption-bottom">PRÉFÉRENCES</div>
      <Link href="/settings" onClick={() => setMobileOpen(false)} className={cn('nav-link', pathname.startsWith('/settings') && 'nav-link-active')}>
        <Settings2 size={18} strokeWidth={1.8} /><span>Paramètres</span>
      </Link>
      <div className="sidebar-help-card">
        <div className="help-card-icon"><CircleHelp size={16} /></div>
        <div><strong>Besoin d’aide ?</strong><span>Votre espace est privé.</span></div>
      </div>
      <div className="sidebar-profile">
        <div className="profile-avatar">{initials(displayName, 'A')}</div>
        <div className="profile-meta"><strong>{displayName}</strong><span>Administrateur</span></div>
        <button className="profile-logout" onClick={() => signOut({ callbackUrl: '/login' })} aria-label="Se déconnecter" title="Se déconnecter"><LogOut size={16} /></button>
      </div>
    </>
  );

  return (
    <div className="app-frame">
      <aside className="sidebar">{sideContent}</aside>
      {mobileOpen && <div className="mobile-backdrop" onClick={() => setMobileOpen(false)}><aside className="mobile-sidebar" onClick={(event) => event.stopPropagation()}><button className="mobile-close" onClick={() => setMobileOpen(false)} aria-label="Fermer"><X size={20} /></button>{sideContent}</aside></div>}
      <main className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="mobile-menu-button" onClick={() => setMobileOpen(true)} aria-label="Ouvrir le menu"><Menu size={20} /></button>
            <div className="breadcrumb"><span>Assurialis</span><span className="breadcrumb-separator">/</span><strong>{active?.label ?? 'Espace privé'}</strong></div>
          </div>
          <div className="topbar-right">
            <span className="topbar-env"><span className="live-dot" /> Espace sécurisé</span>
            <button className="topbar-icon" aria-label="Aide"><CircleHelp size={18} /></button>
            <div className="topbar-avatar">{initials(displayName, 'A')}</div>
          </div>
        </header>
        <div className="main-content">{children}</div>
      </main>
    </div>
  );
}
