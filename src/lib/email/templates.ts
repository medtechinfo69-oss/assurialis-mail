export type EmailTemplateBlock =
  | { id: string; type: 'heading'; text: string }
  | { id: string; type: 'paragraph'; text: string }
  | { id: string; type: 'button'; text: string; url: string }
  | { id: string; type: 'divider' };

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

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character);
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

export function renderTemplatePreviewHtml(template: Pick<EmailTemplate, 'subject' | 'preheader' | 'blocks'>, contact: TemplateContact = SAMPLE_CONTACT) {
  const blocks = template.blocks.map((block) => {
    if (block.type === 'heading') {
      return `<h1 style="margin:0 0 20px;color:#0b2a5b;font-family:Arial,sans-serif;font-size:24px;line-height:1.3">${textWithPersonalization(block.text, contact)}</h1>`;
    }
    if (block.type === 'paragraph') {
      return `<p style="margin:0 0 18px;color:#42536a;font-family:Arial,sans-serif;font-size:16px;line-height:1.65">${textWithPersonalization(block.text, contact)}</p>`;
    }
    if (block.type === 'divider') {
      return '<hr style="height:1px;margin:22px 0;border:0;background:#e7edf4">';
    }
    const label = textWithPersonalization(block.text, contact);
    const href = isSafeHttpsUrl(block.url) && block.url.trim() ? ` href="${escapeHtml(new URL(block.url.trim()).toString())}"` : '';
    return `<p style="margin:8px 0 22px"><a${href} style="display:inline-block;padding:13px 20px;border-radius:8px;background:#0b2a5b;color:#ffffff;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;text-decoration:none">${label}</a></p>`;
  }).join('\n');
  const hiddenPreheader = textWithPersonalization(template.preheader, contact);
  const safeSubject = textWithPersonalization(template.subject, contact);
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:; base-uri 'none'; form-action 'none'"><title>${safeSubject}</title></head><body style="margin:0;padding:0;background:#f3f6fa"><div style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden">${hiddenPreheader}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f6fa"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:collapse"><tr><td style="padding:20px 24px;background:#0b2a5b;color:#ffffff;font-family:Arial,sans-serif;font-size:18px;font-weight:bold;letter-spacing:.04em">ASSURIALIS</td></tr><tr><td style="padding:34px 30px;background:#ffffff">${blocks}</td></tr><tr><td style="padding:20px 24px;background:#edf2f6;color:#728097;font-family:Arial,sans-serif;font-size:12px;line-height:1.6">L’assurance en toute confiance.<br>Ce modèle est un aperçu de contenu, pas un envoi. Les coordonnées et mentions obligatoires seront configurées dans les phases suivantes.</td></tr></table></td></tr></table></body></html>`;
}
