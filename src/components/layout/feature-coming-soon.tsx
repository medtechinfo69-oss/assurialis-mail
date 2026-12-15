import type { LucideIcon } from 'lucide-react';
import { ArrowUpRight, Check } from 'lucide-react';

export function FeatureComingSoon({ icon: Icon, eyebrow, title, description }: { icon: LucideIcon; eyebrow: string; title: string; description: string }) {
  return (
    <div className="page-wrap animate-fade-in">
      <div className="feature-preview-card">
        <div className="feature-preview-orb feature-orb-one" /><div className="feature-preview-orb feature-orb-two" />
        <div className="feature-content">
          <div className="feature-icon"><Icon size={23} /></div>
          <span className="eyebrow text-teal">{eyebrow} · EN PRÉPARATION</span>
          <h1>{title}</h1>
          <p>{description}</p>
          <div className="feature-status"><span><Check size={15} /> Socle sécurisé</span><span><Check size={15} /> Connecté à vos contacts</span><span className="feature-pill">À venir</span></div>
        </div>
        <div className="feature-side-note"><div className="side-note-line" /><span>ASSURIALIS<br />L’assurance en toute confiance</span><ArrowUpRight size={17} /></div>
      </div>
    </div>
  );
}
