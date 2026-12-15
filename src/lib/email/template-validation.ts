import { z } from 'zod';
import { findUnsupportedPersonalizationTokens, isSafeHttpsUrl } from '@/lib/email/templates';

function personalizedText(max: number) {
  return z.string().trim().max(max).superRefine((value, context) => {
    const unsupported = findUnsupportedPersonalizationTokens(value);
    for (const token of unsupported) {
      context.addIssue({ code: 'custom', message: `Variable de personnalisation inconnue : {{${token}}}.` });
    }
  });
}

const blockId = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const headingSchema = z.object({ id: blockId, type: z.literal('heading'), text: personalizedText(600).min(1) });
const paragraphSchema = z.object({ id: blockId, type: z.literal('paragraph'), text: personalizedText(3000).min(1) });
const buttonSchema = z.object({
  id: blockId,
  type: z.literal('button'),
  text: personalizedText(120).min(1),
  url: z.string().trim().max(2048).refine(isSafeHttpsUrl, 'Le lien doit être une URL HTTPS valide.'),
});
const dividerSchema = z.object({ id: blockId, type: z.literal('divider') });

export const emailTemplateBlockSchema = z.discriminatedUnion('type', [headingSchema, paragraphSchema, buttonSchema, dividerSchema]);

const subjectSchema = personalizedText(255).min(1);
const preheaderSchema = personalizedText(255);

export const emailTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().max(280).default(''),
  subject: subjectSchema,
  preheader: preheaderSchema.default(''),
  blocks: z.array(emailTemplateBlockSchema).min(1).max(40),
}).superRefine((template, context) => {
  const ids = template.blocks.map((block) => block.id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Chaque bloc doit avoir un identifiant unique.' });
  }
  if (!template.blocks.some((block) => block.type !== 'divider')) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Ajoutez au moins un bloc de contenu.' });
  }
});

export type EmailTemplateInput = z.infer<typeof emailTemplateSchema>;
