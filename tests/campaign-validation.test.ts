import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('@/lib/campaign-audience', () => ({
  campaignAudienceSchema: z.discriminatedUnion('type', [z.object({ type: z.literal('all') }).strict(), z.object({ type: z.literal('list'), listId: z.string() }).strict(), z.object({ type: z.literal('segment'), segmentId: z.string() }).strict()]),
}));

import { campaignContentBlockSchema, campaignDraftSchema } from '@/lib/campaign-validation';

const draft = {
  name: 'Test campagne',
  subject: 'Nouvelle offre',
  preheader: '',
  audience: { type: 'all' as const },
  blocks: [
    { id: 'title', type: 'heading' as const, text: 'Bonjour' },
    { id: 'body', type: 'paragraph' as const, text: 'Texte du message' },
    { id: 'brand', type: 'brand' as const, text: 'Ma marque' },
    { id: 'footer', type: 'footer' as const, text: 'Adresse\nInformations légales' },
  ],
};

describe('campaignDraftSchema', () => {
  it('allows newlines in message and footer copy', () => {
    expect(campaignDraftSchema.safeParse(draft).success).toBe(true);
  });

  it('accepts saved brand and footer blocks in the send worker content schema', () => {
    expect(campaignContentBlockSchema.array().safeParse(draft.blocks).success).toBe(true);
  });

  it('rejects control characters in the subject to prevent header injection', () => {
    const result = campaignDraftSchema.safeParse({ ...draft, subject: 'Sujet\nBcc: attacker@example.com' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === 'subject')).toBe(true);
    }
  });
});
