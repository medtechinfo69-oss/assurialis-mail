import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Désinscription', robots: { index: false, follow: false, nocache: true } };

type PageProps = { searchParams: Promise<{ token?: string | string[] }> };

export default async function UnsubscribePage({ searchParams }: PageProps) {
  const params = await searchParams;
  const raw = Array.isArray(params.token) ? params.token[0] : params.token;
  const token = raw && /^[A-Za-z0-9_-]{20,128}$/.test(raw) ? raw : '';
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#f4f7fa', fontFamily: 'Arial, sans-serif' }}>
      <section style={{ width: 'min(100%, 520px)', padding: 32, border: '1px solid #e4ebf2', borderRadius: 16, background: '#fff', boxShadow: '0 12px 35px rgba(16,37,74,.05)' }}>
        <span style={{ color: '#0b8a96', fontSize: 11, fontWeight: 700, letterSpacing: '.14em' }}>ASSURIALIS</span>
        <h1 style={{ margin: '12px 0', color: '#0b2a5b', fontSize: 25 }}>Se désinscrire des campagnes</h1>
        {token ? <>
          <p style={{ color: '#66778d', fontSize: 15, lineHeight: 1.65 }}>Confirmez votre demande pour ne plus recevoir de campagnes marketing Assurialis. Cette action ne modifie pas vos services ou contrats.</p>
          <form action={`/api/unsubscribe?token=${encodeURIComponent(token)}`} method="post">
            <button type="submit" style={{ minHeight: 44, padding: '0 18px', border: 0, borderRadius: 9, color: '#fff', background: '#0b2a5b', fontWeight: 700, cursor: 'pointer' }}>Confirmer la désinscription</button>
          </form>
        </> : <p style={{ color: '#66778d', fontSize: 15, lineHeight: 1.65 }}>Ce lien est invalide ou incomplet. Revenez au message reçu et ouvrez à nouveau le lien de désinscription.</p>}
        <p style={{ marginTop: 24, color: '#8b98a8', fontSize: 12 }}>Assurialis · L’assurance en toute confiance</p>
      </section>
    </main>
  );
}
