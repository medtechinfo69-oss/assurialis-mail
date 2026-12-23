import { z } from 'zod';
import { findUnsupportedPersonalizationTokens } from '@/lib/email/templates';
import { emailTemplateBlockSchema } from '@/lib/email/template-validation';
import { campaignAudienceSchema } from '@/lib/campaign-audience';

function personalizedText(max: number) {
  return z.string().trim().max(max).superRefine((value, context) => {
    for (const token of findUnsupportedPersonalizationTokens(value)) {
      context.addIssue({ code: 'custom', message: `Variable de personnalisation inconnue : {{${token}}}.` });
    }
  });
}

// Header fields must not contain CR/LF or other control chars (header injection),
// but body copy such as footer text is allowed to contain normal line breaks.
function headerText(max: number) {
  return personalizedText(max).superRefine((value, context) => {
    if (/[\u0000-\u001f\u007f]/.test(value)) {
      context.addIssue({ code: 'custom', message: 'Les caractères de contrôle ne sont pas autorisés dans l’objet ou le pré-en-tête.' });
    }
  });
}

const boundedStyleInt = (min: number, max: number) => z.number().finite().transform((value) => Math.min(max, Math.max(min, Math.round(value))));
const metaStyle = { color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), bgColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), linkColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), align: z.enum(['left', 'center', 'right']).optional(), fontSize: boundedStyleInt(10, 32).optional(), padding: boundedStyleInt(8, 48).optional() };
const campaignMetaSchema = z.object({ id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/), type: z.literal('footer'), text: personalizedText(1000), ...metaStyle });
const campaignBrandSchema = z.object({ id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/), type: z.literal('brand'), text: personalizedText(80).min(1), ...metaStyle });

// The worker consumes stored campaign content, which also includes editor-only
// brand/footer blocks in addition to ordinary email-template blocks.
export const campaignContentBlockSchema = z.union([emailTemplateBlockSchema, campaignMetaSchema, campaignBrandSchema]);

export const campaignDraftSchema = z.object({
  name: z.string().trim().min(2).max(160),
  subject: headerText(255).min(1),
  preheader: headerText(255).default(''),
  senderId: z.string().trim().min(1).max(128).nullable().optional(),
  smtpAccountId: z.string().trim().min(1).max(128).nullable().optional(),
  templateId: z.string().trim().max(128).nullable().optional(),
  templateName: z.string().trim().max(120).nullable().optional(),
  audience: campaignAudienceSchema,
  blocks: z.array(campaignContentBlockSchema).min(1).max(42),
}).superRefine((campaign, context) => {
  if (campaign.senderId && campaign.smtpAccountId) {
    context.addIssue({ code: 'custom', path: ['senderId'], message: 'Choisissez un seul expéditeur (domaine vérifié ou compte SMTP direct).' });
  }
  const ids = campaign.blocks.map((block) => block.id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Chaque bloc doit avoir un identifiant unique.' });
  }
  if (campaign.blocks.filter((block) => block.type === 'brand').length > 1) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Un seul nom de marque est autorisé.' });
  }
  if (campaign.blocks.filter((block) => block.type === 'footer').length > 1) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Un seul pied de page est autorisé.' });
  }
  if (!campaign.blocks.some((block) => block.type !== 'divider' && block.type !== 'footer' && block.type !== 'brand')) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Ajoutez au moins un bloc de contenu.' });
  }
});

export type CampaignDraftInput = z.infer<typeof campaignDraftSchema>;

export function formatCampaignDraftIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const [root, index, field] = issue.path;
    if (root === 'name') return `Nom de campagne : ${issue.message}`;
    if (root === 'subject') return `Objet : ${issue.message}`;
    if (root === 'preheader') return `Pré-en-tête : ${issue.message}`;
    if (root === 'audience') return `Audience : ${issue.message}`;
    if (root === 'blocks' && typeof index === 'number') {
      const blockLabel = `Bloc ${index + 1}${typeof field === 'string' ? ` (${field})` : ''}`;
      return `${blockLabel} : ${issue.message}`;
    }
    return issue.message;
  });
}
