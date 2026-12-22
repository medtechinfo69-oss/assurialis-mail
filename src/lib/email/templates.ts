export type BlockAlign = 'left' | 'center' | 'right';

export type EmailTemplateBlock =
  | { id: string; type: 'heading'; text: string; color?: string; align?: BlockAlign; fontSize?: number }
  | { id: string; type: 'paragraph'; text: string; color?: string; align?: BlockAlign; fontSize?: number }
  | { id: string; type: 'button'; text: string; url: string; bgColor?: string; textColor?: string; align?: BlockAlign }
  | { id: string; type: 'image'; url: string; alt: string; linkUrl?: string; widthPct?: number; align?: BlockAlign }
  | { id: string; type: 'spacer'; height: number }
  | { id: string; type: 'html'; html: string }
  | { id: string; type: 'divider' }
  | { id: string; type: 'footer'; text: string; color?: string; bgColor?: string; linkColor?: string; align?: BlockAlign; fontSize?: number; padding?: number }
  | { id: string; type: 'brand'; text: string; color?: string; bgColor?: string; linkColor?: string; align?: BlockAlign; fontSize?: number; padding?: number };

export type TemplateContact = { prenom: string; nom: string; email: string };

export type EmailTemplate = {
  id: string;
  name: string;
  category: string;
  description: string;
  subject: string;
  preheader: string;
  blocks: EmailTemplateBlock[];
  isBuiltin: boolean;
  createdAt?: string | Date;
  updatedAt?: string | Date;
};

export const PERSONALIZATION_FIELDS = [
  { key: 'prenom', label: 'Prénom', example: 'Camille' },
  { key: 'nom', label: 'Nom', example: 'Martin' },
  { key: 'email', label: 'Adresse e-mail', example: 'camille.martin@example.com' },
] as const;

export const SAMPLE_CONTACT: TemplateContact = {
  prenom: 'Camille',
  nom: 'Martin',
  email: 'camille.martin@example.com',
};

export const HTML_SNIPPETS: Array<{ key: string; label: string; description: string; html: string }> = [
  {
    key: 'offer-card',
    label: 'Carte offre',
    description: 'Encadré coloré avec badge et bouton CTA',
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#f0fbfc;border:1.5px solid #9fd8df;border-radius:12px;margin:16px 0">
  <tr>
    <td style="padding:22px 24px;font-family:Arial,sans-serif">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:#0FA3B1;color:#ffffff;font-size:11px;font-weight:bold;letter-spacing:.05em;text-transform:uppercase">Offre Assurialis</div>
      <h2 style="margin:12px 0 8px;color:#0B2A5B;font-size:20px;line-height:1.3">Économisez jusqu’à 20 % sur vos garanties</h2>
      <p style="margin:0 0 16px;color:#334e6b;font-size:14px;line-height:1.6">Bonjour {{prenom}}, profitez d’un bilan personnalisé offert pour vérifier vos contrats auto, habitation et santé.</p>
      <a href="https://assurialis-mail.vercel.app" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#0B2A5B;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none">Demander mon devis gratuit</a>
    </td>
  </tr>
</table>`,
  },
  {
    key: 'comparison-table',
    label: 'Tableau garanties',
    description: '2 colonnes claires pour comparer des avantages',
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;font-family:Arial,sans-serif;border:1px solid #d5e2ee">
  <tr>
    <th align="left" style="padding:11px 14px;background:#0B2A5B;color:#ffffff;font-size:13px">Garantie incluse</th>
    <th align="left" style="padding:11px 14px;background:#0B2A5B;color:#ffffff;font-size:13px">Avantage client</th>
  </tr>
  <tr>
    <td style="padding:10px 14px;border-bottom:1px solid #e6edf5;color:#162b47;font-size:13px"><strong>Assistance 24h/24</strong></td>
    <td style="padding:10px 14px;border-bottom:1px solid #e6edf5;color:#36506e;font-size:13px">Intervention rapide partout en France</td>
  </tr>
  <tr>
    <td style="padding:10px 14px;border-bottom:1px solid #e6edf5;color:#162b47;font-size:13px"><strong>Conseiller dédié</strong></td>
    <td style="padding:10px 14px;border-bottom:1px solid #e6edf5;color:#36506e;font-size:13px">Un seul interlocuteur à votre écoute</td>
  </tr>
  <tr>
    <td style="padding:10px 14px;color:#162b47;font-size:13px"><strong>Tarif transparent</strong></td>
    <td style="padding:10px 14px;color:#36506e;font-size:13px">Sans frais cachés ni mauvaise surprise</td>
  </tr>
</table>`,
  },
  {
    key: 'promo-banner',
    label: 'Bannière bleu nuit',
    description: 'Bandeau visuel impactant Assurialis',
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#0B2A5B;border-radius:12px;margin:16px 0">
  <tr>
    <td align="center" style="padding:26px 22px;font-family:Arial,sans-serif;color:#ffffff">
      <div style="font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8be9ec;font-weight:bold">Bilan annuel 2026</div>
      <div style="margin:8px 0 6px;font-size:22px;font-weight:bold;line-height:1.25">Protégez ce qui compte vraiment</div>
      <div style="font-size:14px;color:#dbe8f6;line-height:1.5">Un échange de 10 minutes suffit pour optimiser votre couverture, {{prenom}}.</div>
    </td>
  </tr>
</table>`,
  },
  {
    key: 'signature',
    label: 'Signature Assurialis',
    description: 'Bloc signature pro avec coordonnées',
    html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-top:2px solid #0FA3B1;margin-top:20px;padding-top:16px;font-family:Arial,sans-serif">
  <tr>
    <td style="padding:14px 0 0">
      <strong style="color:#0B2A5B;font-size:15px">L’équipe Assurialis</strong><br>
      <span style="color:#0a7f8a;font-size:12px;font-weight:bold">L’assurance en toute confiance</span><br>
      <span style="color:#4f647d;font-size:12px">Répondez directement à cet e-mail pour échanger avec un conseiller.</span>
    </td>
  </tr>
</table>`,
  },
];

export const BUILT_IN_TEMPLATES: EmailTemplate[] = [
  {
    id: 'builtin-habitation',
    name: 'Protection du foyer',
    category: 'Habitation',
    description: 'Un point de départ pour présenter les solutions liées au logement.',
    subject: 'Un foyer serein, ça se prépare',
    preheader: 'Quelques repères pour protéger votre logement.',
    isBuiltin: true,
    blocks: [
      { id: 'habitation-title', type: 'heading', text: 'Bonjour {{prenom}},' },
      { id: 'habitation-intro', type: 'paragraph', text: 'Votre logement accompagne les moments importants du quotidien. Il mérite une attention adaptée à votre situation.' },
      { id: 'habitation-detail', type: 'paragraph', text: 'Découvrez les solutions de protection qui peuvent être étudiées avec votre conseiller Assurialis.' },
      { id: 'habitation-button', type: 'button', text: 'En savoir plus', url: '' },
      { id: 'habitation-divider', type: 'divider' },
      { id: 'habitation-close', type: 'paragraph', text: 'Une question ? Notre équipe reste à votre écoute.' },
    ],
  },
  {
    id: 'builtin-auto',
    name: 'Mobilité en confiance',
    category: 'Automobile',
    description: 'Une introduction sobre pour une communication autour de la mobilité.',
    subject: 'Sur la route, restez bien accompagné',
    preheader: 'Des repères pour faire le point sur votre mobilité.',
    isBuiltin: true,
    blocks: [
      { id: 'auto-title', type: 'heading', text: 'Bonjour {{prenom}},' },
      { id: 'auto-intro', type: 'paragraph', text: 'Les besoins évoluent avec vos trajets et votre quotidien. Prendre un moment pour faire le point peut vous aider à y voir plus clair.' },
      { id: 'auto-detail', type: 'paragraph', text: 'Votre conseiller Assurialis peut vous accompagner dans l’examen des options adaptées à votre situation.' },
      { id: 'auto-button', type: 'button', text: 'Découvrir les options', url: '' },
      { id: 'auto-close', type: 'paragraph', text: 'Nous restons disponibles pour répondre à vos questions.' },
    ],
  },
  {
    id: 'builtin-prevoyance',
    name: 'Prendre soin de l’essentiel',
    category: 'Santé & prévoyance',
    description: 'Un modèle de sensibilisation à adapter aux garanties réellement proposées.',
    subject: 'Prendre soin de l’essentiel',
    preheader: 'Un échange pour faire le point sur vos besoins.',
    isBuiltin: true,
    blocks: [
      { id: 'prevoyance-title', type: 'heading', text: 'Bonjour {{prenom}},' },
      { id: 'prevoyance-intro', type: 'paragraph', text: 'Chaque situation est différente. Un échange avec votre conseiller peut être l’occasion de revoir vos besoins de santé et de prévoyance.' },
      { id: 'prevoyance-detail', type: 'paragraph', text: 'Les informations et solutions présentées doivent toujours être vérifiées au regard de votre contrat et de votre situation personnelle.' },
      { id: 'prevoyance-button', type: 'button', text: 'Contacter mon conseiller', url: '' },
      { id: 'prevoyance-close', type: 'paragraph', text: 'Merci de votre confiance, {{prenom}}.' },
    ],
  },
  {
    id: 'builtin-service',
    name: 'À vos côtés',
    category: 'Service client',
    description: 'Une base pour partager une information ou accompagner un suivi client.',
    subject: 'Nous restons à vos côtés',
    preheader: 'Votre équipe Assurialis reste disponible.',
    isBuiltin: true,
    blocks: [
      { id: 'service-title', type: 'heading', text: 'Bonjour {{prenom}},' },
      { id: 'service-intro', type: 'paragraph', text: 'Nous souhaitons vous tenir informé et vous accompagner au mieux dans vos démarches.' },
      { id: 'service-detail', type: 'paragraph', text: 'Ajoutez ici une information claire, utile et vérifiée, en précisant les prochaines étapes si nécessaire.' },
      { id: 'service-divider', type: 'divider' },
      { id: 'service-close', type: 'paragraph', text: 'Bien cordialement,\nL’équipe Assurialis' },
    ],
  },
];

const PERSONALIZATION_KEYS = new Set<string>(PERSONALIZATION_FIELDS.map(({ key }) => key));
const TOKEN_PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

export function safeHexColor(value: string | undefined, fallback: string) {
  return value && HEX_COLOR_RE.test(value.trim()) ? value.trim() : fallback;
}

export function safeAlign(value: string | undefined): BlockAlign {
  return value === 'center' || value === 'right' ? value : 'left';
}

export function findUnsupportedPersonalizationTokens(value: string) {
  return Array.from(value.matchAll(TOKEN_PATTERN), (match) => (match[1] ?? '').trim())
    .filter((key) => !PERSONALIZATION_KEYS.has(key));
}

export function isSafeHttpsUrl(value: string) {
  if (!value.trim()) return true;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function isSafeImageUrl(value: string) {
  if (isSafeHttpsUrl(value)) return true;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
}

/**
 * Sanitizes freeform email HTML while keeping rich formatting, tables, inline CSS,
 * links, and HTTPS/data images. Strips scripts, iframes, objects, forms, event
 * handlers (on*=), and unsafe URL schemes (javascript:, vbscript:, data:text/html).
 */
export function sanitizeCustomHtml(raw: string): string {
  if (!raw) return '';
  let out = raw;
  // Remove dangerous tags together with their contents
  out = out.replace(/<\s*(script|style|iframe|object|embed|applet|form|svg|math|noscript|template)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  // Remove self-closing/void dangerous tags
  out = out.replace(/<\s*(script|style|iframe|object|embed|applet|form|input|button|textarea|select|meta|link|base|frame|frameset)[^>]*\/?>/gi, '');
  // Strip inline event handlers: onclick="...", onload='...', onmouseover=...
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // Neutralize javascript:, vbscript:, and non-image data: URLs in href/src/background/action
  out = out.replace(/\b(href|src|background|poster|action)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi, (match, attr: string, _whole: string, dQuoted?: string, sQuoted?: string, unquoted?: string) => {
    const val = (dQuoted ?? sQuoted ?? unquoted ?? '').trim();
    const compact = val.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
    if (compact.startsWith('javascript:') || compact.startsWith('vbscript:')) {
      return `${attr}="#"`;
    }
    if (compact.startsWith('data:') && !compact.startsWith('data:image/')) {
      return `${attr}="#"`;
    }
    return match;
  });
  // Neutralize CSS expression() / url(javascript:...) inside inline style attributes
  out = out.replace(/\bstyle\s*=\s*("([^"]*)"|'([^']*)')/gi, (_m, _w: string, dVal?: string, sVal?: string) => {
    const val = (dVal ?? sVal ?? '').replace(/expression\s*\([^)]*\)/gi, '').replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript):[^)]*\)/gi, '');
    return `style="${val.replace(/"/g, '&quot;')}"`;
  });
  return out;
}

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|tr|h[1-6]|li|table)\s*>/gi, '\n')
    .replace(/<\s*(?:td|th)[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function textWithPersonalization(value: string, contact: TemplateContact) {
  let output = '';
  let cursor = 0;
  for (const match of value.matchAll(TOKEN_PATTERN)) {
    const index = match.index ?? 0;
    output += escapeHtml(value.slice(cursor, index));
    const key = (match[1] ?? '').trim();
    const replacement = PERSONALIZATION_KEYS.has(key)
      ? contact[key as keyof TemplateContact]
      : match[0];
    output += escapeHtml(replacement);
    cursor = index + match[0].length;
  }
  output += escapeHtml(value.slice(cursor));
  return output.replace(/\r\n|\r|\n/g, '<br>');
}

export function personalizePlainText(value: string, contact: TemplateContact) {
  return value.replace(TOKEN_PATTERN, (token, rawKey: string) => {
    const key = rawKey.trim();
    return PERSONALIZATION_KEYS.has(key) ? contact[key as keyof TemplateContact] : token;
  });
}

export function renderBlockHtml(
  block: EmailTemplateBlock,
  contact: TemplateContact,
  options?: { resolveButtonHref?: (blockId: string, url: string) => string; preview?: boolean },
): string {
  if (block.type === 'heading') {
    const color = safeHexColor(block.color, '#0b2a5b');
    const align = safeAlign(block.align);
    const fontSize = Math.min(48, Math.max(16, Math.round(block.fontSize ?? 24)));
    return `<h1 style="margin:0 0 18px;color:${color};font-family:Arial,sans-serif;font-size:${fontSize}px;line-height:1.3;text-align:${align}">${textWithPersonalization(block.text, contact)}</h1>`;
  }
  if (block.type === 'paragraph') {
    const color = safeHexColor(block.color, '#42536a');
    const align = safeAlign(block.align);
    const fontSize = Math.min(32, Math.max(12, Math.round(block.fontSize ?? 16)));
    return `<p style="margin:0 0 16px;color:${color};font-family:Arial,sans-serif;font-size:${fontSize}px;line-height:1.65;text-align:${align}">${textWithPersonalization(block.text, contact)}</p>`;
  }
  if (block.type === 'footer' || block.type === 'brand') return '';
  if (block.type === 'divider') {
    return '<hr style="height:1px;margin:22px 0;border:0;background:#e3ebf3">';
  }
  if (block.type === 'spacer') {
    const h = Math.min(96, Math.max(8, Math.round(Number(block.height) || 24)));
    return `<div style="height:${h}px;line-height:${h}px;font-size:1px">&nbsp;</div>`;
  }
  if (block.type === 'image') {
    const align = safeAlign(block.align);
    const widthPct = Math.min(100, Math.max(20, Math.round(Number(block.widthPct) || 100)));
    if (!block.url.trim() || !isSafeImageUrl(block.url)) {
      return `<div style="margin:12px 0;padding:18px;border:1.5px dashed #cbd8e6;border-radius:10px;text-align:center;color:#607691;font-family:Arial,sans-serif;font-size:13px">Image (ajoutez une URL HTTPS valide)</div>`;
    }
    const imgSrc = escapeHtml(new URL(block.url.trim()).toString());
    const alt = escapeHtml(block.alt || '');
    const imgTag = `<img src="${imgSrc}" alt="${alt}" style="display:inline-block;width:${widthPct}%;max-width:100%;height:auto;border:0;border-radius:8px">`;
    const wrapped = block.linkUrl?.trim() && isSafeHttpsUrl(block.linkUrl)
      ? `<a href="${escapeHtml(options?.preview ? '#preview' : (options?.resolveButtonHref?.(block.id, block.linkUrl) ?? new URL(block.linkUrl.trim()).toString()))}" style="text-decoration:none">${imgTag}</a>`
      : imgTag;
    return `<div style="margin:12px 0 18px;text-align:${align}">${wrapped}</div>`;
  }
  if (block.type === 'html') {
    const sanitized = sanitizeCustomHtml(block.html);
    // Replace {{prenom}}, {{nom}}, {{email}} safely with escaped contact values
    const personalized = sanitized.replace(TOKEN_PATTERN, (token, rawKey: string) => {
      const key = rawKey.trim();
      return PERSONALIZATION_KEYS.has(key) ? escapeHtml(contact[key as keyof TemplateContact]) : token;
    });
    return `<div style="margin:8px 0 14px">${personalized}</div>`;
  }
  // button
  const label = textWithPersonalization(block.text, contact);
  const bg = safeHexColor(block.bgColor, '#0b2a5b');
  const fg = safeHexColor(block.textColor, '#ffffff');
  const align = safeAlign(block.align);
  const rawUrl = block.url.trim();
  if (!rawUrl && !options?.preview) {
    return `<p style="margin:10px 0 20px;text-align:${align}"><span style="display:inline-block;padding:13px 22px;border-radius:8px;background:#eaf0f7;color:#40536a;font-family:Arial,sans-serif;font-size:14px;font-weight:bold">${label}</span></p>`;
  }
  const href = rawUrl && isSafeHttpsUrl(rawUrl)
    ? ` href="${escapeHtml(options?.resolveButtonHref ? options.resolveButtonHref(block.id, rawUrl) : new URL(rawUrl).toString())}"`
    : '';
  return `<p style="margin:10px 0 20px;text-align:${align}"><a${href} style="display:inline-block;padding:13px 22px;border-radius:8px;background:${bg};color:${fg};font-family:Arial,sans-serif;font-size:14px;font-weight:bold;text-decoration:none">${label}</a></p>`;
}

export function renderTemplatePreviewHtml(template: Pick<EmailTemplate, 'subject' | 'preheader' | 'blocks'>, contact: TemplateContact = SAMPLE_CONTACT) {
  const blocks = template.blocks.map((block) => renderBlockHtml(block, contact, { preview: true })).join('\n');
  const hiddenPreheader = textWithPersonalization(template.preheader, contact);
  const safeSubject = textWithPersonalization(template.subject, contact);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; base-uri 'none'; form-action 'none'"><title>${safeSubject}</title></head><body style="margin:0;padding:0;background:#f3f6fa"><div style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${hiddenPreheader}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fa"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:collapse;border-radius:10px;overflow:hidden;box-shadow:0 4px 16px rgba(11,42,91,.07)"><tr><td style="padding:20px 24px;background:#0b2a5b;color:#ffffff;font-family:Arial,sans-serif;font-size:18px;font-weight:bold;letter-spacing:.05em">ASSURIALIS</td></tr><tr><td style="padding:30px 28px;background:#ffffff">${blocks}</td></tr><tr><td style="padding:18px 24px;background:#edf2f6;color:#5a6e86;font-family:Arial,sans-serif;font-size:12px;line-height:1.6">L’assurance en toute confiance.<br>Aperçu du modèle · Les liens de désinscription sont ajoutés automatiquement lors de l’envoi.</td></tr></table></td></tr></table></body></html>`;
}
