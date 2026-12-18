import type { EmailTemplateBlock, TemplateContact } from '@/lib/email/templates';
import { personalizePlainText } from '@/lib/email/templates';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

function personalizedHtmlText(value: string, contact: TemplateContact) {
  return escapeHtml(personalizePlainText(value, contact)).replace(/\r\n|\r|\n/g, '<br>');
}

export type CampaignEmailContent = {
  subject: string;
  preheader: string;
  blocks: EmailTemplateBlock[];
};

export type CampaignRenderOptions = {
  contact: TemplateContact;
  unsubscribeUrl: string;
  consentUrl?: string;
  trackingPixelUrl?: string | null;
  trackLink?: (blockId: string, targetUrl: string) => string;
  preview?: boolean;
};

export function renderCampaignEmail(content: CampaignEmailContent, options: CampaignRenderOptions) {
  const { contact, unsubscribeUrl, trackingPixelUrl, trackLink, preview = false } = options;
  const subject = personalizePlainText(content.subject, contact);
  const preheader = personalizePlainText(content.preheader, contact);
  const htmlBlocks = content.blocks.map((block) => {
    if (block.type === 'heading') {
      return `<h1 style="margin:0 0 20px;color:#0b2a5b;font-family:Arial,sans-serif;font-size:24px;line-height:1.3">${personalizedHtmlText(block.text, contact)}</h1>`;
    }
    if (block.type === 'paragraph') {
      return `<p style="margin:0 0 18px;color:#42536a;font-family:Arial,sans-serif;font-size:16px;line-height:1.65">${personalizedHtmlText(block.text, contact)}</p>`;
    }
    if (block.type === 'divider') {
      return '<hr style="height:1px;margin:22px 0;border:0;background:#e7edf4">';
    }
    const label = personalizedHtmlText(block.text, contact);
    if (!block.url.trim()) {
      return `<p style="margin:8px 0 22px"><span style="display:inline-block;padding:13px 20px;border-radius:8px;background:#eaf0f7;color:#40536a;font-family:Arial,sans-serif;font-size:14px;font-weight:bold">${label}</span></p>`;
    }
    const href = preview ? '#preview' : (trackLink ? trackLink(block.id, block.url) : block.url);
    return `<p style="margin:8px 0 22px"><a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 20px;border-radius:8px;background:#0b2a5b;color:#ffffff;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;text-decoration:none">${label}</a></p>`;
  }).join('\n');
  const unsubscribeHref = preview ? '#unsubscribe' : unsubscribeUrl;
  const pixel = !preview && trackingPixelUrl
    ? `<img src="${escapeHtml(trackingPixelUrl)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;outline:none">`
    : '';
  const consentAction = !preview && options.consentUrl ? `<p style="margin:20px 0 0;color:#42536a;font-family:Arial,sans-serif;font-size:14px;line-height:1.6">Pour accéder au comparatif et gérer séparément vos autorisations, <a href="${escapeHtml(options.consentUrl)}" style="color:#0b2a5b">consultez vos choix de consentement</a>.</p>` : '';
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:0;background:#f3f6fa"><div style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${personalizedHtmlText(content.preheader, contact)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fa"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:collapse"><tr><td style="padding:20px 24px;background:#0b2a5b;color:#ffffff;font-family:Arial,sans-serif;font-size:18px;font-weight:bold;letter-spacing:.04em">ASSURIALIS</td></tr><tr><td style="padding:34px 30px;background:#ffffff">${htmlBlocks}${consentAction}</td></tr><tr><td style="padding:20px 24px;background:#edf2f6;color:#728097;font-family:Arial,sans-serif;font-size:12px;line-height:1.7">Assurialis · L’assurance en toute confiance.<br>Vous recevez cette communication après avoir donné votre consentement. <a href="${escapeHtml(unsubscribeHref)}" style="color:#0b2a5b;text-decoration:underline">Se désinscrire</a>.</td></tr><tr><td>${pixel}</td></tr></table></td></tr></table></body></html>`;
  const textBlocks = content.blocks.flatMap((block) => {
    if (block.type === 'divider') return [''];
    if (block.type === 'button') {
      const label = personalizePlainText(block.text, contact);
      const url = block.url.trim() ? (preview ? block.url : (trackLink ? trackLink(block.id, block.url) : block.url)) : '';
      return [url ? `${label}: ${url}` : label];
    }
    return [personalizePlainText(block.text, contact)];
  });
  const text = [
    ...textBlocks,
    '',
    'Assurialis · L’assurance en toute confiance.',
    'Vous recevez cette communication après avoir donné votre consentement.',
    `Se désinscrire : ${preview ? '' : unsubscribeUrl}`,
    ...(!preview && options.consentUrl ? [`Gérer vos choix et accéder au comparatif : ${options.consentUrl}`] : []),
  ].join('\n');
  return { subject, preheader, html, text };
}

export function renderCampaignPreviewHtml(content: CampaignEmailContent, contact: TemplateContact) {
  return renderCampaignEmail(content, { contact, unsubscribeUrl: '#unsubscribe', preview: true }).html;
}
