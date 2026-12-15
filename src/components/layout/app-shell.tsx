'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useState } from 'react';
import {
  BarChart3, ChevronDown, CircleHelp, ContactRound, FileText, LayoutDashboard,
  LogOut, Menu, Send, Settings2, ShieldAlert, ShieldCheck, X, Zap,
} from 'lucide-react';
import { cn, initials } from '@/lib/utils';

const navigation = [
  { label: 'Tableau de bord', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Contacts', href: '/contacts', icon: ContactRound },
  { label: 'Campagnes', href: '/campaigns', icon: Send },
  { label: 'Modèles', href: '/templates', icon: FileText },
  { label: 'Score spam', href: '/spam-checker', icon: ShieldAlert },
  { label: 'Automatisations', href: '/automations', icon: Zap },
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
        <div className="sidebar-logo-frame">
          <Image src="/assurialis-logo.jpg" alt="Assurialis — L’assurance en toute confiance" width={360} height={240} priority />
        </div>
      </Link>
      <div className="sidebar-workspace">
        <span className="workspace-avatar">A</span>
        <span className="workspace-text"><strong>Assurialis</strong><small>Espace marketing privé</small></span>
        <ChevronDown size={15} className="workspace-chevron" />
      </div>
      <div className="nav-caption">ESPACE DE TRAVAIL</div>
      <nav className="sidebar-nav" aria-label="Navigation principale">
        {navigation.map((item) => {
          const Icon = item.icon;
          const isActive = active?.href === item.href;
          return (
            <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className={cn('nav-link', isActive && 'nav-link-active')}>
              <Icon size={19} strokeWidth={isActive ? 2.3 : 2} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="sidebar-spacer" />
      <div className="nav-caption nav-caption-bottom">PRÉFÉRENCES</div>
      <Link href="/settings" onClick={() => setMobileOpen(false)} className={cn('nav-link', pathname.startsWith('/settings') && 'nav-link-active')}>
        <Settings2 size={19} strokeWidth={2} /><span>Paramètres & SMTP</span>
      </Link>
      <div className="sidebar-help-card">
        <div className="help-card-icon"><CircleHelp size={17} /></div>
        <div><strong>Espace privé sécurisé</strong><span>Accès réservé · RGPD</span></div>
      </div>
      <div className="sidebar-profile">
        <div className="profile-avatar">{initials(displayName, 'A')}</div>
        <div className="profile-meta"><strong>{displayName}</strong><span>Administrateur</span></div>
        <button className="profile-logout" onClick={() => signOut({ callbackUrl: '/login' })} aria-label="Se déconnecter" title="Se déconnecter"><LogOut size={17} /></button>
      </div>
    </>
  );

  return (
    <div className="app-frame">
      <aside className="sidebar">{sideContent}</aside>
      {mobileOpen && (
        <div className="mobile-backdrop" onClick={() => setMobileOpen(false)}>
          <aside className="mobile-sidebar" onClick={(event) => event.stopPropagation()}>
            <button className="mobile-close" onClick={() => setMobileOpen(false)} aria-label="Fermer"><X size={20} /></button>
            {sideContent}
          </aside>
        </div>
      )}
      <main className="app-main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="mobile-menu-button" onClick={() => setMobileOpen(true)} aria-label="Ouvrir le menu"><Menu size={22} /></button>
            <div className="breadcrumb">
              <span>Assurialis</span>
              <span className="breadcrumb-separator">/</span>
              <strong>{active?.label ?? (pathname.startsWith('/settings') ? 'Paramètres & SMTP' : 'Espace privé')}</strong>
            </div>
          </div>
          <div className="topbar-right">
            <span className="topbar-env"><span className="live-dot" /> Espace sécurisé</span>
            <Link href="/settings" className="topbar-icon" aria-label="Paramètres" title="Paramètres & SMTP"><Settings2 size={18} /></Link>
            <div className="topbar-avatar">{initials(displayName, 'A')}</div>
          </div>
        </header>
        <div className="main-content">{children}</div>
      </main>
    </div>
  );
}
