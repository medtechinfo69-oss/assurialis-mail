import { describe, expect, it } from 'vitest';
import {
  htmlToPlainText,
  renderTemplatePreviewHtml,
  sanitizeCustomHtml,
} from '@/lib/email/templates';
import { emailTemplateSchema } from '@/lib/email/template-validation';
import { renderCampaignEmail } from '@/lib/email/campaign-render';

describe('Template Studio Pro — Free HTML & Rich Blocks', () => {
  it('keeps safe inline-styled HTML tables/links and strips scripts, event handlers, and javascript URLs', () => {
    const raw = `<div style="padding:12px;color:#0B2A5B" onclick="alert(1)"><script>evil()</script><a href="javascript:alert(2)">Bad</a><a href="https://assurialis-mail.vercel.app">Bon lien</a><img src="https://example.com/a.png" onerror="steal()"></div>`;
    const clean = sanitizeCustomHtml(raw);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onclick=');
    expect(clean).not.toContain('onerror=');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('color:#0B2A5B');
    expect(clean).toContain('https://assurialis-mail.vercel.app');
    expect(clean).toContain('https://example.com/a.png');
  });

  it('converts rich HTML blocks cleanly into readable plain text fallback', () => {
    const text = htmlToPlainText('<h2>Bonjour</h2><p>Votre&nbsp;devis est <strong>prêt</strong>.</p><p>Merci</p>');
    expect(text).toContain('Bonjour');
    expect(text).toContain('Votre devis est prêt.');
    expect(text).toContain('Merci');
  });

  it('validates html, image, spacer, and styled heading/button blocks via Zod', () => {
    const parsed = emailTemplateSchema.safeParse({
      name: 'Offre HTML sur mesure',
      category: 'Promotion',
      description: 'Test',
      subject: 'Bonjour {{prenom}}',
      preheader: 'Découvrez notre offre',
      blocks: [
        { id: 'h1', type: 'heading', text: 'Titre {{prenom}}', color: '#0B2A5B', align: 'center' },
        { id: 'sp1', type: 'spacer', height: 24 },
        { id: 'im1', type: 'image', url: 'https://example.com/banner.jpg', alt: 'Bannière', widthPct: 100, align: 'center' },
        { id: 'ht1', type: 'html', html: '<table><tr><td>Offre spéciale pour {{prenom}}</td></tr></table>' },
        { id: 'bt1', type: 'button', text: 'Voir', url: 'https://assurialis-mail.vercel.app', bgColor: '#0FA3B1', textColor: '#ffffff', align: 'center' },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('renders custom HTML and escapes personalization variables in both preview and campaign output', () => {
    const content = {
      subject: 'Offre {{prenom}}',
      preheader: 'Aperçu',
      blocks: [
        { id: 'ht1', type: 'html' as const, html: '<p style="color:#0FA3B1">Salut {{prenom}}!</p><script>x()</script>' },
        { id: 'sp1', type: 'spacer' as const, height: 16 },
      ],
    };
    const contact = { prenom: '<Camille>', nom: 'Martin', email: 'c@example.com' };
    const preview = renderTemplatePreviewHtml(content, contact);
    expect(preview).toContain('Salut &lt;Camille&gt;!');
    expect(preview).not.toContain('<script>');
    expect(preview).toContain('height:16px');

    const email = renderCampaignEmail(content, { contact, unsubscribeUrl: 'https://example.com/unsub' });
    expect(email.html).toContain('Salut &lt;Camille&gt;!');
    expect(email.html).not.toContain('<script>');
    expect(email.text).toContain('Salut <Camille>!');
  });

  it('renders campaign-specific editable footer text while retaining an unsubscribe link', () => {
    const email = renderCampaignEmail({
      subject: 'Info', preheader: '',
      blocks: [
        { id: 'campaign-brand', type: 'brand', text: 'Mon Assurialis {{prenom}}', bgColor: '#334455', color: '#fefefe', align: 'center', fontSize: 22 },
        { id: 'body', type: 'paragraph', text: 'Message principal', color: '#123456', align: 'right', fontSize: 19 },

        { id: 'hero', type: 'image', url: 'https://assurialis-mail.vercel.app/api/campaign-assets/01234567-89ab-cdef-0123-456789abcdef', alt: 'Visuel', linkUrl: 'https://example.com/offre' },
        { id: 'legal-footer', type: 'footer', text: 'Assurialis · {{prenom}}\nTexte légal modifié', bgColor: '#eeeeee', color: '#555555', align: 'center', fontSize: 14 }
      ],
    }, { contact: { prenom: '<Camille>', nom: 'Martin', email: 'c@example.com' }, unsubscribeUrl: 'https://example.com/unsubscribe?token=abc' });
    expect(email.html).toContain('Mon Assurialis &lt;Camille&gt;');
    expect(email.html).toContain('background:#334455;color:#fefefe');
    expect(email.html).toContain('font-size:22px');
    expect(email.html).toContain('font-size:19px');
    expect(email.html).toContain('text-align:right');
    expect(email.html).toContain('background:#eeeeee;color:#555555');
    expect(email.html).toContain('font-size:14px;line-height:1.7;text-align:center');
    expect(email.html).toContain('href="https://example.com/offre"');
    expect(email.html).toContain('Assurialis · &lt;Camille&gt;<br>Texte légal modifié');
    expect(email.html).toContain('href="https://example.com/unsubscribe?token=abc"');
    expect(email.text).toContain('Assurialis · <Camille>');
    expect(email.text).toContain('Se désinscrire : https://example.com/unsubscribe?token=abc');
  });
});
