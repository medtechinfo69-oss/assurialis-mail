import type { EmailTemplateBlock, TemplateContact } from '@/lib/email/templates';
import { escapeHtml, htmlToPlainText, personalizePlainText, renderBlockHtml, safeAlign, safeHexColor, sanitizeCustomHtml } from '@/lib/email/templates';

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
  trackingPixelUrl?: string | null;
  trackLink?: (blockId: string, targetUrl: string) => string;
  preview?: boolean;
};

export function renderCampaignEmail(content: CampaignEmailContent, options: CampaignRenderOptions) {
  const { contact, unsubscribeUrl, trackingPixelUrl, trackLink, preview = false } = options;
  const subject = personalizePlainText(content.subject, contact);
  const preheader = personalizePlainText(content.preheader, contact);
  const footer = content.blocks.find((block) => block.type === 'footer') as Extract<EmailTemplateBlock, { type: 'footer' }> | undefined;
  const brand = content.blocks.find((block) => block.type === 'brand') as Extract<EmailTemplateBlock, { type: 'brand' }> | undefined;
  const brandText = brand ? escapeHtml(personalizePlainText(brand.text, contact)) : 'ASSURIALIS';
  const brandColor = safeHexColor(brand?.color, '#ffffff');
  const brandBackground = safeHexColor(brand?.bgColor, '#0b2a5b');
  const brandAlign = safeAlign(brand?.align ?? 'left');
  const brandFontSize = Math.min(32, Math.max(10, Math.round(brand?.fontSize ?? 18)));
  const brandPadding = Math.min(48, Math.max(8, Math.round(brand?.padding ?? 20)));
  const footerText = footer ? personalizedHtmlText(footer.text, contact) : 'Assurialis · L’assurance en toute confiance.<br>Vous recevez cette communication après avoir donné votre consentement.';
  const footerColor = safeHexColor(footer?.color, '#728097');
  const footerBackground = safeHexColor(footer?.bgColor, '#edf2f6');
  const footerAlign = safeAlign(footer?.align ?? 'left');
  const footerFontSize = Math.min(32, Math.max(10, Math.round(footer?.fontSize ?? 12)));
  const footerPadding = Math.min(48, Math.max(8, Math.round(footer?.padding ?? 20)));
  const unsubscribeColor = safeHexColor(footer?.linkColor, '#0b2a5b');
  const htmlBlocks = content.blocks.filter((block) => block.type !== 'footer' && block.type !== 'brand').map((block) =>
    renderBlockHtml(block, contact, {
      preview,
      resolveButtonHref: (blockId, url) => (preview ? '#preview' : (trackLink ? trackLink(blockId, url) : url)),
    }),
  ).join('\n');

  const unsubscribeHref = preview ? '#unsubscribe' : unsubscribeUrl;
  const pixel = !preview && trackingPixelUrl
    ? `<img src="${escapeHtml(trackingPixelUrl)}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;outline:none">`
    : '';
  const unsubscribeLink = unsubscribeUrl ? ` <a href="${escapeHtml(unsubscribeHref)}" style="color:${unsubscribeColor};text-decoration:underline">Se désinscrire</a>.` : '';
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:0;background:#f3f6fa"><div style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${personalizedHtmlText(content.preheader, contact)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fa"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:collapse"><tr><td style="padding:${brandPadding}px 24px;background:${brandBackground};color:${brandColor};font-family:Arial,sans-serif;font-size:${brandFontSize}px;font-weight:bold;letter-spacing:.04em;text-align:${brandAlign}">${brandText}</td></tr><tr><td style="padding:34px 30px;background:#ffffff">${htmlBlocks}</td></tr><tr><td style="padding:${footerPadding}px 24px;background:${footerBackground};color:${footerColor};font-family:Arial,sans-serif;font-size:${footerFontSize}px;line-height:1.7;text-align:${footerAlign}">${footerText}${unsubscribeLink}</td></tr><tr><td>${pixel}</td></tr></table></td></tr></table></body></html>`;

  const textBlocks = content.blocks.filter((block) => block.type !== 'footer' && block.type !== 'brand').flatMap((block) => {
    if (block.type === 'divider' || block.type === 'spacer') return [''];
    if (block.type === 'image') return [block.alt ? `[Image: ${block.alt}]` : ''];
    if (block.type === 'html') {
      const plain = personalizePlainText(htmlToPlainText(sanitizeCustomHtml(block.html)), contact);
      return plain ? [plain] : [];
    }
    if (block.type === 'button') {
      const label = personalizePlainText(block.text, contact);
      const url = block.url.trim() ? (preview ? block.url : (trackLink ? trackLink(block.id, block.url) : block.url)) : '';
      return [url ? `${label}: ${url}` : label];
    }
    return [personalizePlainText(block.text, contact)];
  });

  const footerPlain = footer?.text ? personalizePlainText(footer.text, contact) : 'Assurialis · L’assurance en toute confiance.\nVous recevez cette communication après avoir donné votre consentement.';
  const text = [...textBlocks, '', footerPlain, ...(unsubscribeUrl || preview ? [`Se désinscrire : ${preview ? '' : unsubscribeUrl}`] : [])].join('\n');
  return { subject, preheader, html, text };
}

export function renderCampaignPreviewHtml(content: CampaignEmailContent, contact: TemplateContact) {
  return renderCampaignEmail(content, { contact, unsubscribeUrl: '#unsubscribe', preview: true }).html;
}
