import { z } from 'zod';
import { emailTemplateBlockSchema } from '@/lib/email/template-validation';

const automationMetaStyle = { color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), bgColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), linkColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), align: z.enum(['left', 'center', 'right']).optional(), fontSize: z.number().int().min(10).max(32).optional(), padding: z.number().int().min(8).max(48).optional() };
const automationBrandBlockSchema = z.object({ id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/), type: z.literal('brand'), text: z.string().trim().min(1).max(80), ...automationMetaStyle });
const automationFooterBlockSchema = z.object({ id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/), type: z.literal('footer'), text: z.string().max(1000), ...automationMetaStyle });
const automationEmailBlockSchema = z.union([emailTemplateBlockSchema, automationBrandBlockSchema, automationFooterBlockSchema]);
const automationEmailBlocksSchema = z.array(automationEmailBlockSchema).min(1, 'Ajoutez au moins un bloc e-mail.').max(40).superRefine((blocks, context) => {
  const ids = blocks.map((block) => block.id);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'Les blocs doivent avoir des identifiants uniques.' });
  if (blocks.filter((block) => block.type === 'brand').length > 1) context.addIssue({ code: 'custom', message: 'Un seul en-tête de marque est autorisé.' });
  if (blocks.filter((block) => block.type === 'footer').length > 1) context.addIssue({ code: 'custom', message: 'Un seul pied de page est autorisé.' });
});

export type AutomationTrigger =
  | 'CONTACT_CREATED'
  | 'OPENED_NO_CLICK'
  | 'ENGAGEMENT_THRESHOLD'
  | 'RENEWAL_ANNIVERSARY'
  | 'INACTIVE_DAYS';

export type AutomationTriggerInfo = {
  label: string;
  shortLabel: string;
  when: string;
  example: string;
  usesDelay: boolean;
  delayLabel: string;
  usesThreshold: boolean;
  isInternalAlert: boolean;
};

export const AUTOMATION_TRIGGER_INFO: Record<AutomationTrigger, AutomationTriggerInfo> = {
  CONTACT_CREATED: {
    label: 'Nouveau contact inscrit',
    shortLabel: 'Bienvenue',
    when: 'Se déclenche automatiquement à chaque inscription via un formulaire RGPD (ou lors d’une exécution manuelle sur la liste choisie).',
    example: 'Envoie un e-mail de bienvenue chaleureux dès qu’un prospect s’inscrit.',
    usesDelay: false,
    delayLabel: 'Délai (heures)',
    usesThreshold: false,
    isInternalAlert: false,
  },
  OPENED_NO_CLICK: {
    label: 'Ouvert sans clic',
    shortLabel: 'Relance douce',
    when: 'Cible les contacts actifs ayant ouvert une campagne depuis au moins X heures sans avoir cliqué sur un lien.',
    example: 'Relance 48 h après ouverture pour répondre aux questions sur un devis.',
    usesDelay: true,
    delayLabel: 'Délai après ouverture (heures)',
    usesThreshold: false,
    isInternalAlert: false,
  },
  ENGAGEMENT_THRESHOLD: {
    label: 'Alerte lead chaud (score)',
    shortLabel: 'Lead chaud',
    when: 'Détecte les contacts actifs dont le score d’engagement atteint ou dépasse le seuil (0–100) et envoie une alerte récapitulative à l’administrateur.',
    example: 'Alerte dès qu’un prospect atteint 70 points pour un rappel téléphonique.',
    usesDelay: false,
    delayLabel: 'Délai (heures)',
    usesThreshold: true,
    isInternalAlert: true,
  },
  RENEWAL_ANNIVERSARY: {
    label: 'Anniversaire / échéance contrat',
    shortLabel: 'Échéance',
    when: 'Cible les contacts actifs inscrits/consentants depuis au moins X heures (ex. 720 h = 30 j ou 8040 h = ~11 mois) pour un point conseil.',
    example: 'Propose une révision des garanties auto/habitation avant reconduction.',
    usesDelay: true,
    delayLabel: 'Ancienneté minimale (heures)',
    usesThreshold: false,
    isInternalAlert: false,
  },
  INACTIVE_DAYS: {
    label: 'Contact inactif',
    shortLabel: 'Réengagement',
    when: 'Cible les contacts actifs qui n’ont ouvert aucun e-mail depuis au moins X heures (ex. 2160 h = 90 jours).',
    example: 'Vérifie si le contact souhaite toujours recevoir vos conseils assurance.',
    usesDelay: true,
    delayLabel: 'Inactivité minimale (heures)',
    usesThreshold: false,
    isInternalAlert: false,
  },
};

export const AUTOMATION_TRIGGER_LABELS: Record<string, string> = {
  CONTACT_CREATED: AUTOMATION_TRIGGER_INFO.CONTACT_CREATED.label,
  OPENED_NO_CLICK: AUTOMATION_TRIGGER_INFO.OPENED_NO_CLICK.label,
  ENGAGEMENT_THRESHOLD: AUTOMATION_TRIGGER_INFO.ENGAGEMENT_THRESHOLD.label,
  RENEWAL_ANNIVERSARY: AUTOMATION_TRIGGER_INFO.RENEWAL_ANNIVERSARY.label,
  INACTIVE_DAYS: AUTOMATION_TRIGGER_INFO.INACTIVE_DAYS.label,
};

export type AutomationPreset = {
  key: string;
  name: string;
  description: string;
  trigger: AutomationTrigger;
  delayHours: number;
  threshold: number;
  subject: string;
  bodyText: string;
};

export const AUTOMATION_PRESETS: AutomationPreset[] = [
  {
    key: 'welcome',
    name: 'Bienvenue nouveau contact',
    description: 'Envoie un message chaleureux dès qu’un contact s’inscrit via votre formulaire RGPD.',
    trigger: 'CONTACT_CREATED',
    delayHours: 0,
    threshold: 0,
    subject: 'Bienvenue chez Assurialis, {{prenom}}',
    bodyText: 'Bonjour {{prenom}},\n\nMerci pour votre confiance. Votre espace Assurialis vous accompagnera avec des conseils clairs sur vos contrats d’assurance auto, habitation et santé.\n\nÀ très bientôt,\nL’équipe Assurialis — L’assurance en toute confiance.',
  },
  {
    key: 'opened-no-click',
    name: 'Relance ouvert sans clic',
    description: 'Relance en douceur les contacts ayant ouvert une campagne sans cliquer après 48 heures.',
    trigger: 'OPENED_NO_CLICK',
    delayHours: 48,
    threshold: 0,
    subject: 'Une question sur votre devis, {{prenom}} ?',
    bodyText: 'Bonjour {{prenom}},\n\nVous avez récemment consulté notre message et nous restons à votre disposition pour répondre à vos questions ou adapter vos garanties.\n\nBien cordialement,\nVotre conseiller Assurialis.',
  },
  {
    key: 'hot-lead',
    name: 'Alerte lead chaud',
    description: 'Vous alerte par e-mail dès qu’un prospect atteint 70 points d’engagement ou plus.',
    trigger: 'ENGAGEMENT_THRESHOLD',
    delayHours: 0,
    threshold: 70,
    subject: '[Alerte Lead] {{prenom}} {{nom}} est très engagé',
    bodyText: 'Le contact {{prenom}} {{nom}} ({{email}}) a dépassé le seuil d’engagement défini sur Assurialis Mail. Pensez à le recontacter rapidement.',
  },
  {
    key: 'renewal',
    name: 'Point annuel / échéance contrat',
    description: 'Planifie un point conseil avant la reconduction des contrats habitation, auto ou santé.',
    trigger: 'RENEWAL_ANNIVERSARY',
    delayHours: 720,
    threshold: 0,
    subject: '{{prenom}}, faisons le point sur vos garanties',
    bodyText: 'Bonjour {{prenom}},\n\nVotre contrat approche de son échéance. Profitez-en pour vérifier vos garanties et comparer vos options sans engagement.\n\nL’équipe Assurialis.',
  },
  {
    key: 'reengage',
    name: 'Réengagement contacts inactifs',
    description: 'Prend des nouvelles après 90 jours sans ouverture pour préserver la délivrabilité.',
    trigger: 'INACTIVE_DAYS',
    delayHours: 2160,
    threshold: 0,
    subject: 'Souhaitez-vous toujours recevoir nos conseils, {{prenom}} ?',
    bodyText: 'Bonjour {{prenom}},\n\nNous voulions vérifier que nos actualités assurance vous sont toujours utiles. Si vous souhaitez ne plus les recevoir, vous pouvez vous désinscrire en un clic.\n\nBien cordialement,\nAssurialis.',
  },
];

export const triggerEnumSchema = z.enum([
  'CONTACT_CREATED',
  'OPENED_NO_CLICK',
  'ENGAGEMENT_THRESHOLD',
  'RENEWAL_ANNIVERSARY',
  'INACTIVE_DAYS',
]);

export const automationCreateSchema = z.object({
  name: z.string().trim().min(2, 'Nom trop court (2 caractères min).').max(140),
  description: z.string().trim().max(320).optional().default(''),
  trigger: triggerEnumSchema,
  enabled: z.boolean().optional().default(false),
  delayHours: z.coerce.number().int().min(0).max(8760).default(0),
  threshold: z.coerce.number().int().min(0).max(100).default(70),
  subject: z.string().trim().min(2, 'Objet requis (2 caractères min).').max(255),
  preheader: z.string().trim().max(255).optional().default(''),
  bodyText: z.string().trim().min(5, 'Message requis (5 caractères min).').max(10000),
  content: automationEmailBlocksSchema.optional(),
  listId: z.string().trim().max(128).nullable().optional(),
});

export const automationUpdateSchema = z
  .object({
    name: z.string().trim().min(2, 'Nom trop court.').max(140).optional(),
    description: z.string().trim().max(320).optional(),
    trigger: triggerEnumSchema.optional(),
    enabled: z.boolean().optional(),
    delayHours: z.coerce.number().int().min(0).max(8760).optional(),
    threshold: z.coerce.number().int().min(0).max(100).optional(),
    subject: z.string().trim().min(2, 'Objet requis.').max(255).optional(),
    preheader: z.string().trim().max(255).optional(),
    bodyText: z.string().trim().min(5, 'Message requis.').max(10000).optional(),
    content: automationEmailBlocksSchema.optional(),
    listId: z.string().trim().max(128).nullable().optional(),
  })
  .strict();

export const signupFormCreateSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/, 'Identifiant d’URL invalide (ex. devis-auto).'),
  title: z.string().trim().min(2, 'Titre trop court.').max(140),
  description: z.string().trim().max(400).optional().default(''),
  buttonLabel: z.string().trim().min(1, 'Texte du bouton requis.').max(60).optional().default('S’inscrire'),
  consentText: z.string().trim().min(10, 'Texte de consentement RGPD trop court.').max(500),
  successMessage: z
    .string()
    .trim()
    .min(5, 'Message de confirmation trop court.')
    .max(300)
    .optional()
    .default('Merci, votre inscription a bien été enregistrée.'),
  listId: z.string().trim().max(128).nullable().optional(),
  enabled: z.boolean().optional().default(true),
});

export const signupFormUpdateSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/, 'Identifiant d’URL invalide (ex. devis-auto).')
      .optional(),
    title: z.string().trim().min(2, 'Titre trop court.').max(140).optional(),
    description: z.string().trim().max(400).optional(),
    buttonLabel: z.string().trim().min(1, 'Texte du bouton requis.').max(60).optional(),
    consentText: z.string().trim().min(10, 'Texte RGPD trop court.').max(500).optional(),
    successMessage: z.string().trim().min(5, 'Message de confirmation trop court.').max(300).optional(),
    listId: z.string().trim().max(128).nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export function renderAutomationText(
  template: string,
  contact: { prenom?: string | null; nom?: string | null; email?: string | null },
) {
  const prenom = (contact.prenom ?? '').trim() || 'Client';
  const nom = (contact.nom ?? '').trim();
  const email = (contact.email ?? '').trim();
  return template
    .replace(/\{\{\s*prenom\s*\}\}/gi, prenom)
    .replace(/\{\{\s*nom\s*\}\}/gi, nom)
    .replace(/\{\{\s*email\s*\}\}/gi, email);
}

function escapeHtmlAttr(value: string) {
  return value.replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] ?? ch
  ));
}

export function formatDelayLabel(hours: number): string {
  if (!hours || hours <= 0) return 'Immédiat';
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} jour${days > 1 ? 's' : ''} (${hours} h)`;
  }
  return `${hours} h`;
}

export function buildEmbedSnippet(
  appOrigin: string,
  form: { slug: string; title: string; consentText: string; buttonLabel: string },
) {
  const endpoint = `${escapeHtmlAttr(appOrigin.replace(/\/$/, ''))}/api/forms/subscribe`;
  const slug = escapeHtmlAttr(form.slug);
  const title = escapeHtmlAttr(form.title);
  const consent = escapeHtmlAttr(form.consentText);
  const button = escapeHtmlAttr(form.buttonLabel);
  return `<!-- Formulaire RGPD Assurialis : ${title} -->
<form action="${endpoint}" method="POST" style="max-width:420px;font-family:Arial,sans-serif;padding:20px;border:1px solid #d5e2ee;border-radius:12px">
  <input type="hidden" name="slug" value="${slug}" />
  <input type="text" name="website" style="display:none" tabindex="-1" autocomplete="off" />
  <h3 style="margin:0 0 12px;color:#0B2A5B">${title}</h3>
  <input type="text" name="prenom" placeholder="Prénom" style="width:100%;padding:10px;margin-bottom:8px;border:1px solid #ccd8e5;border-radius:7px" />
  <input type="text" name="nom" placeholder="Nom" style="width:100%;padding:10px;margin-bottom:8px;border:1px solid #ccd8e5;border-radius:7px" />
  <input type="email" name="email" required placeholder="Votre e-mail" style="width:100%;padding:10px;margin-bottom:10px;border:1px solid #ccd8e5;border-radius:7px" />
  <label style="display:flex;gap:8px;font-size:12px;color:#334a63;margin-bottom:12px">
    <input type="checkbox" name="consent" value="true" required />
    <span>${consent}</span>
  </label>
  <button type="submit" style="width:100%;padding:11px;border:0;border-radius:7px;background:#0B2A5B;color:#fff;font-weight:bold;cursor:pointer">${button}</button>
</form>`;
}
