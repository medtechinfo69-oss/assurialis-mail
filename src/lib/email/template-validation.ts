import { z } from 'zod';
import { findUnsupportedPersonalizationTokens, isSafeHttpsUrl, isSafeImageUrl } from '@/lib/email/templates';

function personalizedText(max: number) {
  return z.string().trim().max(max).superRefine((value, context) => {
    const unsupported = findUnsupportedPersonalizationTokens(value);
    for (const token of unsupported) {
      context.addIssue({ code: 'custom', message: `Variable de personnalisation inconnue : {{${token}}}.` });
    }
  });
}

const blockId = z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/);
const hexColor = z.string().trim().regex(/^#[0-9a-fA-F]{3,8}$/, 'Couleur hexadécimale invalide.').optional();
const alignSchema = z.enum(['left', 'center', 'right']).optional();
const boundedInt = (min: number, max: number) => z.number().finite().transform((value) => Math.min(max, Math.max(min, Math.round(value))));

const headingSchema = z.object({
  id: blockId,
  type: z.literal('heading'),
  text: personalizedText(600).min(1),
  color: hexColor,
  align: alignSchema,
  fontSize: boundedInt(16, 48).optional(),
});

const paragraphSchema = z.object({
  id: blockId,
  type: z.literal('paragraph'),
  text: personalizedText(3000).min(1),
  color: hexColor,
  align: alignSchema,
  fontSize: boundedInt(12, 32).optional(),
});

const buttonSchema = z.object({
  id: blockId,
  type: z.literal('button'),
  text: personalizedText(120).min(1),
  url: z.string().trim().max(2048).refine(isSafeHttpsUrl, 'Le lien doit être une URL HTTPS valide.'),
  bgColor: hexColor,
  textColor: hexColor,
  align: alignSchema,
});

const imageSchema = z.object({
  id: blockId,
  type: z.literal('image'),
  url: z.string().trim().max(2048).refine(isSafeImageUrl, 'L’image doit utiliser une URL HTTPS valide.'),
  alt: z.string().trim().max(240).default(''),
  linkUrl: z.string().trim().max(2048).refine(isSafeHttpsUrl, 'Le lien doit être une URL HTTPS valide.').optional(),
  widthPct: boundedInt(20, 100).optional(),
  align: alignSchema,
});

const spacerSchema = z.object({
  id: blockId,
  type: z.literal('spacer'),
  height: boundedInt(8, 96),
});

const htmlSchema = z.object({
  id: blockId,
  type: z.literal('html'),
  html: z.string().max(20000),
});

const dividerSchema = z.object({ id: blockId, type: z.literal('divider') });

export const emailTemplateBlockSchema = z.discriminatedUnion('type', [
  headingSchema,
  paragraphSchema,
  buttonSchema,
  imageSchema,
  spacerSchema,
  htmlSchema,
  dividerSchema,
]);

const subjectSchema = personalizedText(255).min(1);
const preheaderSchema = personalizedText(255);

export const emailTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().max(280).default(''),
  subject: subjectSchema,
  preheader: preheaderSchema.default(''),
  blocks: z.array(emailTemplateBlockSchema).min(1).max(60),
}).superRefine((template, context) => {
  const ids = template.blocks.map((block) => block.id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Chaque bloc doit avoir un identifiant unique.' });
  }
  if (!template.blocks.some((block) => block.type !== 'divider' && block.type !== 'spacer')) {
    context.addIssue({ code: 'custom', path: ['blocks'], message: 'Ajoutez au moins un bloc de contenu.' });
  }
});

export type EmailTemplateInput = z.infer<typeof emailTemplateSchema>;
