import { describe, expect, it } from 'vitest';
import {
  automationUpdateSchema,
  buildEmbedSnippet,
  formatDelayLabel,
  renderAutomationText,
  signupFormUpdateSchema,
} from '@/lib/automations';

describe('Phase 7 Pro — Automatisations & Formulaires RGPD', () => {
  it('personalizes automation subjects and bodies with clean French fallbacks', () => {
    expect(
      renderAutomationText('Bonjour {{prenom}} {{nom}} ({{email}})', {
        prenom: 'Camille',
        nom: 'Martin',
        email: 'camille@exemple.fr',
      }),
    ).toBe('Bonjour Camille Martin (camille@exemple.fr)');

    expect(renderAutomationText('Bonjour {{prenom}}', { prenom: '', email: 'x@y.fr' })).toBe(
      'Bonjour Client',
    );
  });

  it('formats delay hours cleanly for French readers', () => {
    expect(formatDelayLabel(0)).toBe('Immédiat');
    expect(formatDelayLabel(48)).toBe('2 jours (48 h)');
    expect(formatDelayLabel(12)).toBe('12 h');
  });

  it('persists professional visual email blocks and preheaders in workflow updates', () => {
    const result = automationUpdateSchema.safeParse({
      preheader: 'Votre suivi personnalisé',
      content: [
        { id: 'brand', type: 'brand', text: 'ASSURIALIS', bgColor: '#0b2a5b', color: '#ffffff' },
        { id: 'title', type: 'heading', text: 'Bonjour {{prenom}}' },
        { id: 'copy', type: 'paragraph', text: 'Votre message' },
        { id: 'cta', type: 'button', text: 'Voir mon offre', url: 'https://assurialis.fr' },
        { id: 'footer', type: 'footer', text: 'Assurialis · Mentions légales' },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('HTML-escapes untrusted text inside embedded RGPD form snippets', () => {
    const snippet = buildEmbedSnippet('https://assurialis-mail.vercel.app', {
      slug: 'devis-auto',
      title: 'Offre <script>alert(1)</script>',
      consentText: 'Consentement "RGPD" & suivi',
      buttonLabel: 'Valider <b>ici</b>',
    });
    expect(snippet).not.toContain('<script>');
    expect(snippet).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(snippet).toContain('Consentement &quot;RGPD&quot; &amp; suivi');
    expect(snippet).toContain('Valider &lt;b&gt;ici&lt;/b&gt;');
  });

  it('validates full editing schemas for workflows and forms', () => {
    expect(
      automationUpdateSchema.safeParse({
        name: 'Relance devis',
        trigger: 'OPENED_NO_CLICK',
        delayHours: 48,
        threshold: 70,
        subject: 'Une question ?',
        bodyText: 'Bonjour {{prenom}}, nous restons disponibles.',
        listId: null,
        enabled: true,
      }).success,
    ).toBe(true);

    expect(
      signupFormUpdateSchema.safeParse({
        slug: 'devis-sante',
        title: 'Devis Santé',
        buttonLabel: 'Recevoir mon devis',
        consentText: 'J’accepte d’être contacté par Assurialis conformément au RGPD.',
        enabled: false,
      }).success,
    ).toBe(true);

    expect(signupFormUpdateSchema.safeParse({ slug: 'INVALID SLUG!' }).success).toBe(false);
  });
});
