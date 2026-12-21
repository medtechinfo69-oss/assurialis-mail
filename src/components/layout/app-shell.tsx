'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from 'next-auth/react';
import { useState } from 'react';
import {
  BarChart3, ChevronDown, CircleHelp, ContactRound, FileText, LayoutDashboard,
  LogOut, MailPlus, Menu, Send, Settings2, ShieldAlert, ShieldCheck, X, Zap, MessageSquare,
} from 'lucide-react';
import { cn, initials } from '@/lib/utils';
import { useLiveOptional } from '@/components/live/live-provider';

const navigation = [
  { label: 'Tableau de bord', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Contacts', href: '/contacts', icon: ContactRound },
  { label: 'Campagnes', href: '/campaigns', icon: Send },
  { label: 'SMS', href: '/sms', icon: MessageSquare },
  { label: 'Analyse SMS', href: '/sms-analyzer', icon: ShieldCheck },
  { label: 'Comptes d’envoi', href: '/settings', icon: MailPlus },
  { label: 'Modèles', href: '/templates', icon: FileText },
  { label: 'Score spam', href: '/spam-checker', icon: ShieldAlert },
  { label: 'Automatisations', href: '/automations', icon: Zap },
  { label: 'Analyses', href: '/analytics', icon: BarChart3 },
];

export function AppShell({ children, userEmail, userName }: { children: React.ReactNode; userEmail: string; userName?: string | null }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const liveCtx = useLiveOptional();
  const live = liveCtx?.live ?? null;
  const remainingSending = live?.sendingQueue.remainingActive ?? 0;
  const isActivelySending = (live?.sendingQueue.activeCampaignsCount ?? 0) > 0;
  const lastTimeLabel = liveCtx?.lastUpdatedAt
    ? new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(liveCtx.lastUpdatedAt)
    : null;

  const active = navigation.find((item) => pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`)));
  const displayName = userName?.trim() || userEmail.split('@')[0]?.replace(/[._-]+/g, ' ') || 'Administrateur';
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
          let badgeText: string | null = null;
          let badgeTone = '';
          if (item.href === '/campaigns' && remainingSending > 0) {
            badgeText = remainingSending.toLocaleString('fr-FR');
            badgeTone = 'nav-badge-sending';
          } else if (item.href === '/contacts' && live && live.contacts.total > 0) {
            badgeText = live.contacts.total.toLocaleString('fr-FR');
          } else if (item.href === '/automations' && live && live.automations.active > 0) {
            badgeText = String(live.automations.active);
            badgeTone = 'nav-badge-teal';
          }
          return (
            <Link key={item.href} href={item.href} prefetch={true} onClick={() => setMobileOpen(false)} className={cn('nav-link', isActive && 'nav-link-active')}>
              <Icon size={19} strokeWidth={isActive ? 2.3 : 2} />
              <span>{item.label}</span>
              {badgeText && <span className={cn('nav-live-badge live-tabular', badgeTone)}>{badgeText}</span>}
            </Link>
          );
        })}
      </nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-help-card">
        <div className="help-card-icon"><CircleHelp size={17} /></div>
        <div><strong>Espace privé sécurisé</strong><span>Accès réservé · RGPD</span></div>
      </div>
      <div className="sidebar-profile">
        <div className="profile-avatar">{initials(displayName, 'A')}</div>
        <div className="profile-meta" title={userEmail}><strong>{displayName}</strong><span>{userEmail}</span></div>
        <div className="profile-actions">
          <Link href="/settings" onClick={() => setMobileOpen(false)} className="profile-action-btn" aria-label="Paramètres" title="Paramètres & compte"><Settings2 size={16} /></Link>
          <button type="button" className="profile-logout" onClick={() => signOut({ callbackUrl: '/login' })} aria-label="Se déconnecter" title="Se déconnecter"><LogOut size={16} /></button>
        </div>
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
            {isActivelySending ? (
              <Link href="/campaigns" className="topbar-env topbar-env-sending" title="Voir la file d’envoi en direct">
                <span className="live-dot live-dot-pulse" />
                <span className="live-tabular">Envoi · {remainingSending.toLocaleString('fr-FR')} restant{remainingSending > 1 ? 's' : ''}</span>
              </Link>
            ) : liveCtx ? (
              <button
                type="button"
                className={cn('topbar-env topbar-env-btn', (liveCtx.paused || liveCtx.error) && 'topbar-env-paused')}
                onClick={() => liveCtx.setPaused(!liveCtx.paused)}
                title={liveCtx.paused ? 'Reprendre le suivi temps réel' : 'Mettre le suivi temps réel en pause'}
              >
                <span className={cn('live-dot', liveCtx.connected && 'live-dot-pulse', (liveCtx.paused || liveCtx.error) && 'live-dot-muted')} />
                <span className="live-tabular">
                  {liveCtx.error
                    ? liveCtx.error
                    : liveCtx.paused
                      ? 'Pause'
                      : lastTimeLabel
                        ? `En direct · ${lastTimeLabel}`
                        : 'Connexion…'}
                </span>
              </button>
            ) : (
              <span className="topbar-env"><span className="live-dot" /> Espace sécurisé</span>
            )}
            <div className="topbar-account-group" role="group" aria-label="Compte et paramètres">
              <Link href="/settings" className="topbar-group-btn" aria-label="Paramètres" title="Paramètres & compte">
                <Settings2 size={16} />
                <span className="topbar-group-label">Paramètres</span>
              </Link>
              <button
                type="button"
                className="topbar-group-btn topbar-group-logout"
                onClick={() => signOut({ callbackUrl: '/login' })}
                aria-label="Se déconnecter"
                title="Se déconnecter"
              >
                <LogOut size={16} />
                <span className="topbar-group-label">Déconnexion</span>
              </button>
            </div>
            <div className="topbar-avatar" title={`${displayName} · ${userEmail}`}>{initials(displayName, 'A')}</div>
          </div>
        </header>
        <div className="main-content">{children}</div>
      </main>
    </div>
  );
}
