'use client';

import Image from 'next/image';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { FormEvent, useState } from 'react';
import { ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    const response = await signIn('credentials', {
      email,
      password,
      redirect: false,
      callbackUrl: '/dashboard',
    });
    setLoading(false);
    if (response?.error) {
      toast.error('Connexion impossible', { description: 'Vérifiez votre adresse e-mail et votre mot de passe.' });
      return;
    }
    window.location.href = response?.url || '/dashboard';
  }

  return (
    <main className="login-shell">
      <div className="login-left">
        <div className="login-brand">
          <div className="login-logo-wrap"><Image src="/assurialis-logo.jpg" alt="Assurialis — L’assurance en toute confiance" width={320} height={214} priority /></div>
        </div>
        <div className="login-copy">
          <div className="eyebrow"><span className="eyebrow-dot" /> ESPACE PRIVÉ</div>
          <h1>La confiance<br /><span>commence ici.</span></h1>
          <p>Votre espace de communication client, pensé pour l’assurance et la relation durable.</p>
          <div className="login-benefits">
            <div><span className="benefit-icon"><ShieldCheck size={18} /></span><span>Données protégées, accès réservé à votre équipe</span></div>
            <div><span className="benefit-icon"><Sparkles size={18} /></span><span>Une expérience claire, à l’image d’Assurialis</span></div>
          </div>
        </div>
        <div className="login-footer"><span>© {new Date().getFullYear()} Assurialis</span><span>Confidentiel · RGPD</span></div>
      </div>
      <section className="login-right">
        <div className="login-form-card">
          <div className="login-lock"><LockKeyhole size={21} /></div>
          <div className="login-heading">
            <span className="text-teal eyebrow">BON RETOUR</span>
            <h2>Connectez-vous</h2>
            <p>Accédez à votre espace privé Assurialis.</p>
          </div>
          <form className="login-form" onSubmit={onSubmit}>
            <label className="field-label" htmlFor="email">Adresse e-mail</label>
            <input id="email" type="email" autoComplete="username" placeholder="admin@assurialis.fr" value={email} onChange={(event) => setEmail(event.target.value)} required />
            <div className="field-label-row"><label className="field-label" htmlFor="password">Mot de passe</label><span className="field-hint">Accès administrateur</span></div>
            <div className="password-field">
              <input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Votre mot de passe" value={password} onChange={(event) => setPassword(event.target.value)} required />
              <button
                type="button"
                className={`icon-ghost password-toggle${showPassword ? ' is-active' : ''}`}
                onClick={() => setShowPassword((value) => !value)}
                onMouseDown={(event) => event.preventDefault()}
                aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                aria-pressed={showPassword}
                aria-controls="password"
                title={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              >
                {showPassword ? <EyeOff size={18} strokeWidth={2} aria-hidden="true" /> : <Eye size={18} strokeWidth={2} aria-hidden="true" />}
              </button>
            </div>
            <button className="button-primary login-submit" disabled={loading} type="submit">
              {loading ? 'Vérification…' : 'Se connecter'} <ArrowRight size={17} />
            </button>
          </form>
          <div className="login-secure-note"><LockKeyhole size={14} /><span>Accès administrateur protégé par mot de passe.</span></div>
        </div>
        <div className="login-right-bottom">{process.env.NODE_ENV !== 'production' && <Link href="/preview">Aperçu de l’interface</Link>}<span>Besoin d’aide ? Contactez votre administrateur.</span></div>
      </section>
    </main>
  );
}
