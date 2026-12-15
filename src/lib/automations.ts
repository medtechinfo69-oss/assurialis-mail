import { z } from 'zod';

export const AUTOMATION_TRIGGER_LABELS: Record<string, string> = {
  CONTACT_CREATED: 'Nouveau contact inscrit',
  OPENED_NO_CLICK: 'Ouvert sans clic',
  ENGAGEMENT_THRESHOLD: 'Alerte lead chaud (score)',
  RENEWAL_ANNIVERSARY: 'Anniversaire / échéance contrat',
  INACTIVE_DAYS: 'Contact inactif',
};

export type AutomationPreset = {
  key: string;
  name: string;
  description: string;
  trigger: 'CONTACT_CREATED' | 'OPENED_NO_CLICK' | 'ENGAGEMENT_THRESHOLD' | 'RENEWAL_ANNIVERSARY' | 'INACTIVE_DAYS';
  delayHours: number;
  threshold: number;
  subject: string;
  bodyText: string;
};

export const AUTOMATION_PRESETS: AutomationPreset[] = [
  {
    key: 'welcome',
    name: 'Bienvenue nouveau contact',
    description: 'Envoie un message chaleureux dès qu’un contact s’inscrit via votre formulaire RGPD ou un import.',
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
    description: 'Met en avant les prospects dont le score d’engagement atteint 70 points ou plus.',
    trigger: 'ENGAGEMENT_THRESHOLD',
    delayHours: 0,
    threshold: 70,
    subject: '[Alerte Lead] {{prenom}} {{nom}} est très engagé',
    bodyText: 'Le contact {{prenom}} {{nom}} ({{email}}) a dépassé le seuil d’engagement défini sur Assurialis Mail. Pensez à le recontacter rapidement.',
  },
  {
    key: 'renewal',
    name: 'Point annuel / échéance contrat',
    description: 'Planifie un point conseil annuel avant la reconduction des contrats habitation, auto ou santé.',
    trigger: 'RENEWAL_ANNIVERSARY',
    delayHours: 720,
    threshold: 0,
    subject: '{{prenom}}, faisons le point sur vos garanties',
    bodyText: 'Bonjour {{prenom}},\n\nVotre contrat approche de son échéance annuelle. Profitez-en pour vérifier vos garanties et comparer vos options sans engagement.\n\nL’équipe Assurialis.',
  },
  {
    key: 'reengage',
    name: 'Réengagement contacts inactifs',
    description: 'Prend des nouvelles après 90 jours sans ouverture pour préserver la délivrabilité de votre base.',
    trigger: 'INACTIVE_DAYS',
    delayHours: 2160,
    threshold: 0,
    subject: 'Souhaitez-vous toujours recevoir nos conseils, {{prenom}} ?',
    bodyText: 'Bonjour {{prenom}},\n\nNous voulions vérifier que nos actualités assurance vous sont toujours utiles. Si vous souhaitez ne plus les recevoir, vous pouvez vous désinscrire en un clic.\n\nBien cordialement,\nAssurialis.',
  },
];

export const automationCreateSchema = z.object({
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(320).optional().default(''),
  trigger: z.enum(['CONTACT_CREATED', 'OPENED_NO_CLICK', 'ENGAGEMENT_THRESHOLD', 'RENEWAL_ANNIVERSARY', 'INACTIVE_DAYS']),
  enabled: z.boolean().optional().default(false),
  delayHours: z.coerce.number().int().min(0).max(8760).default(0),
  threshold: z.coerce.number().int().min(0).max(100).default(70),
  subject: z.string().trim().min(2).max(255),
  bodyText: z.string().trim().min(5).max(10000),
  listId: z.string().trim().max(128).nullable().optional(),
});

export const signupFormCreateSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/, 'Identifiant d’URL invalide (ex. devis-auto).'),
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(400).optional().default(''),
  buttonLabel: z.string().trim().min(1).max(60).optional().default('S’inscrire'),
  consentText: z.string().trim().min(10).max(500),
  successMessage: z.string().trim().min(5).max(300).optional().default('Merci, votre inscription a bien été enregistrée.'),
  listId: z.string().trim().max(128).nullable().optional(),
  enabled: z.boolean().optional().default(true),
});

export function buildEmbedSnippet(appOrigin: string, form: { slug: string; title: string; consentText: string; buttonLabel: string }) {
  const endpoint = `${appOrigin.replace(/\/$/, '')}/api/forms/subscribe`;
  return `<!-- Formulaire RGPD Assurialis : ${form.title} -->
<form action="${endpoint}" method="POST" style="max-width:420px;font-family:Arial,sans-serif;padding:20px;border:1px solid #d5e2ee;border-radius:12px">
  <input type="hidden" name="slug" value="${form.slug}" />
  <input type="text" name="website" style="display:none" tabindex="-1" autocomplete="off" />
  <h3 style="margin:0 0 12px;color:#0B2A5B">${form.title}</h3>
  <input type="text" name="prenom" placeholder="Prénom" style="width:100%;padding:10px;margin-bottom:8px;border:1px solid #ccd8e5;border-radius:7px" />
  <input type="text" name="nom" placeholder="Nom" style="width:100%;padding:10px;margin-bottom:8px;border:1px solid #ccd8e5;border-radius:7px" />
  <input type="email" name="email" required placeholder="Votre e-mail" style="width:100%;padding:10px;margin-bottom:10px;border:1px solid #ccd8e5;border-radius:7px" />
  <label style="display:flex;gap:8px;font-size:12px;color:#334a63;margin-bottom:12px">
    <input type="checkbox" name="consent" value="true" required />
    <span>${form.consentText}</span>
  </label>
  <button type="submit" style="width:100%;padding:11px;border:0;border-radius:7px;background:#0B2A5B;color:#fff;font-weight:bold;cursor:pointer">${form.buttonLabel}</button>
</form>`;
}
