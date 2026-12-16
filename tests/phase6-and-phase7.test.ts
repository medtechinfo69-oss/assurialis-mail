import { describe, expect, it } from 'vitest';
import { analyzeSpamRisk, extractBodyTextFromBlocks } from '@/lib/spam-checker';
import { automationCreateSchema, buildEmbedSnippet, signupFormCreateSchema } from '@/lib/automations';

describe('Phase 6 — Spam Risk Checker', () => {
  it('scores a clean Assurialis email highly (grade A)', () => {
    const result = analyzeSpamRisk({
      subject: 'Votre bilan assurance habitation 2026',
      preheader: 'Faites le point sur vos garanties avec votre conseiller Assurialis.',
      bodyText:
        'Bonjour Marie,\n\nNous vous proposons de faire le point sur vos contrats d’assurance habitation et auto pour l’année 2026. Notre équipe reste à votre écoute pour vérifier vos garanties, ajuster vos franchises et répondre à vos questions en toute transparence.\n\nConsultez nos conseils : https://assurialis.fr/conseils\n\nBien cordialement,\nAssurialis',
      fromEmail: 'contact@assurialis.fr',
      hasUnsubscribe: true,
      senderDomainVerified: true,
    });
    expect(result.score).toBeGreaterThanOrEqual(92);
    expect(result.grade).toBe('A');
    expect(result.triggersFound).toEqual([]);
  });

  it('penalizes spam trigger words, uppercase subjects, HTTP links and shorteners', () => {
    const result = analyzeSpamRisk({
      subject: 'RE: OFFRE GRATUITE URGENT !!!',
      preheader: '',
      bodyText: 'Cliquez ici pour gagner €€€ ! http://bit.ly/deal',
      hasUnsubscribe: false,
      senderDomainVerified: false,
    });
    expect(result.score).toBeLessThan(45);
    expect(result.grade).toBe('F');
    expect(result.triggersFound.length).toBeGreaterThanOrEqual(2);
    expect(result.stats.httpLinks).toBe(1);
    expect(result.stats.shortenerLinks).toBe(1);
  });

  it('shows green pass status for configured direct Gmail/Outlook/Yahoo SMTP accounts', () => {
    const result = analyzeSpamRisk({
      subject: 'Votre suivi Assurialis de décembre',
      preheader: 'Retrouvez les informations clés concernant votre dossier.',
      bodyText:
        'Bonjour, voici votre résumé mensuel complet avec toutes les informations nécessaires pour préparer la reconduction de vos contrats d’assurance auto, habitation et complémentaire santé avec sérénité.',
      fromEmail: 'medtechinfo69@gmail.com',
      isConsumerMailbox: true,
      hasSmtpAccount: true,
      enabledSmtpCount: 2,
      dailyCapacity: 800,
      hasUnsubscribe: true,
    });
    const authCheck = result.checks.find((c) => c.id === 'dns-auth');
    expect(authCheck?.status).toBe('pass');
    expect(authCheck?.impact).toBe(0);
    expect(result.score).toBeGreaterThanOrEqual(92);
  });

  it('extracts readable body text from email template blocks', () => {
    const text = extractBodyTextFromBlocks([
      { type: 'heading', text: 'Bienvenue' },
      { type: 'paragraph', text: 'Merci de votre confiance.' },
      { type: 'button', text: 'Voir mon espace', url: 'https://assurialis.fr' },
    ]);
    expect(text).toContain('Bienvenue');
    expect(text).toContain('https://assurialis.fr');
  });
});

describe('Phase 7 — Automations & RGPD Signup Forms', () => {
  it('validates automation workflow payloads', () => {
    const parsed = automationCreateSchema.safeParse({
      name: 'Relance ouvert sans clic',
      trigger: 'OPENED_NO_CLICK',
      delayHours: 48,
      subject: 'Une question sur votre devis ?',
      bodyText: 'Bonjour {{prenom}}, nous restons à votre écoute.',
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects invalid signup form slugs and missing consent wording', () => {
    const bad = signupFormCreateSchema.safeParse({
      slug: 'INVALID SLUG!',
      title: 'Test',
      consentText: 'Court',
    });
    expect(bad.success).toBe(false);
  });

  it('builds a valid RGPD HTML embed snippet with honeypot and explicit consent', () => {
    const snippet = buildEmbedSnippet('https://assurialis-mail.vercel.app', {
      slug: 'devis-auto',
      title: 'Devis Auto Assurialis',
      consentText: 'J’accepte de recevoir des conseils assurance.',
      buttonLabel: 'Recevoir mon devis',
    });
    expect(snippet).toContain('action="https://assurialis-mail.vercel.app/api/forms/subscribe"');
    expect(snippet).toContain('name="website"');
    expect(snippet).toContain('name="consent"');
    expect(snippet).toContain('devis-auto');
  });
});
