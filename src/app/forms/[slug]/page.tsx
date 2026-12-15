import { notFound } from 'next/navigation';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ok?: string }>;
};

export default async function PublicSignupFormPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { ok } = await searchParams;
  const form = await prisma.signupForm.findUnique({ where: { slug: slug.toLowerCase() } });
  if (!form || !form.enabled) notFound();

  return (
    <main className="public-form-shell">
      <div className="public-form-card">
        <div className="public-form-logo">
          <img src="/assurialis-logo.jpg" alt="Assurialis — L’assurance en toute confiance" />
        </div>
        <h1>{form.title}</h1>
        {form.description && <p>{form.description}</p>}

        {ok === '1' ? (
          <div className="public-form-success">
            <strong>{form.successMessage}</strong>
            <p style={{ margin: '8px 0 0', fontSize: 13.5, color: '#1b5f4a' }}>
              Votre consentement a bien été enregistré conformément au RGPD.
            </p>
          </div>
        ) : (
          <form action="/api/forms/subscribe" method="POST" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            <input type="hidden" name="slug" value={form.slug} />
            <input type="text" name="website" style={{ display: 'none' }} tabIndex={-1} autoComplete="off" aria-hidden="true" />
            <div className="form-field">
              <label htmlFor="pf-prenom">Prénom</label>
              <input id="pf-prenom" name="prenom" type="text" placeholder="Marie" />
            </div>
            <div className="form-field">
              <label htmlFor="pf-nom">Nom</label>
              <input id="pf-nom" name="nom" type="text" placeholder="Dupont" />
            </div>
            <div className="form-field">
              <label htmlFor="pf-email">Adresse e-mail *</label>
              <input id="pf-email" name="email" type="email" required placeholder="marie.dupont@exemple.fr" />
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 13, color: '#2b4059', lineHeight: 1.5 }}>
              <input type="checkbox" name="consent" value="true" required style={{ marginTop: 3, width: 16, height: 16 }} />
              <span>{form.consentText}</span>
            </label>
            <button type="submit" className="button-primary" style={{ justifyContent: 'center', marginTop: 4 }}>
              {form.buttonLabel}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
