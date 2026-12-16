import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFindUnique, mockDelete, mockActivityCreate, mockTransaction, mockRequireUser } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockDelete: vi.fn(),
  mockActivityCreate: vi.fn(),
  mockTransaction: vi.fn(),
  mockRequireUser: vi.fn(),
}));

vi.mock('@prisma/client', () => ({
  Prisma: {
    PrismaClientKnownRequestError: class PrismaClientKnownRequestError extends Error {
      code: string;
      constructor(message: string, opts: { code: string }) {
        super(message);
        this.code = opts.code;
      }
    },
  },
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    campaign: { findUnique: mockFindUnique },
    $transaction: mockTransaction,
  },
}));

vi.mock('@/lib/api', () => ({
  requireUser: mockRequireUser,
  unauthorized: () => new Response(JSON.stringify({ error: 'Non autorisé.' }), { status: 401 }),
}));

vi.mock('@/lib/campaign-validation', () => ({
  campaignDraftSchema: { safeParse: vi.fn() },
}));

vi.mock('@/lib/campaign-audience', () => ({
  campaignAudienceWhere: vi.fn(),
}));

vi.mock('@/lib/live-metrics', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/live-metrics')>();
  return actual;
});

import { DELETE } from '@/app/api/campaigns/[id]/route';
import { describeActivityActionFr } from '@/lib/live-metrics';
import { Prisma } from '@prisma/client';

describe('Campaign DELETE endpoint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireUser.mockResolvedValue({ id: 'u1', email: 'admin@assurialis.fr' });
    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        campaign: { delete: mockDelete },
        activityLog: { create: mockActivityCreate },
      }),
    );
  });

  it('rejects unauthenticated requests with 401', async () => {
    mockRequireUser.mockResolvedValue(null);
    const res = await DELETE(new Request('https://example.com'), { params: Promise.resolve({ id: 'c1' }) });
    expect(res.status).toBe(401);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('returns 404 when campaign does not exist', async () => {
    mockFindUnique.mockResolvedValue(null);
    const res = await DELETE(new Request('https://example.com'), { params: Promise.resolve({ id: 'missing' }) });
    expect(res.status).toBe(404);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it.each(['DRAFT', 'SCHEDULED', 'SENDING', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'])(
    'deletes campaign with status %s and logs metadata',
    async (status) => {
      mockFindUnique.mockResolvedValue({
        id: `c-${status}`,
        name: `Campagne ${status}`,
        status,
        totalRecipients: 120,
        sentCount: status === 'DRAFT' ? 0 : 45,
      });
      const res = await DELETE(new Request('https://example.com'), {
        params: Promise.resolve({ id: `c-${status}` }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json).toEqual({ ok: true, deletedId: `c-${status}`, previousStatus: status });
      expect(mockDelete).toHaveBeenCalledWith({ where: { id: `c-${status}` } });
      expect(mockActivityCreate).toHaveBeenCalledWith({
        data: {
          actor: 'admin@assurialis.fr',
          action: 'campaign.deleted',
          entity: 'Campaign',
          entityId: `c-${status}`,
          metadata: {
            name: `Campagne ${status}`,
            previousStatus: status,
            totalRecipients: 120,
            sentCount: status === 'DRAFT' ? 0 : 45,
          },
        },
      });
    },
  );

  it('returns 404 on concurrent deletion (P2025)', async () => {
    mockFindUnique.mockResolvedValue({
      id: 'c-race',
      name: 'Race',
      status: 'COMPLETED',
      totalRecipients: 10,
      sentCount: 10,
    });
    mockTransaction.mockRejectedValue(
      new (Prisma.PrismaClientKnownRequestError as unknown as new (m: string, o: { code: string }) => Error)(
        'Record not found',
        { code: 'P2025' },
      ),
    );
    const res = await DELETE(new Request('https://example.com'), { params: Promise.resolve({ id: 'c-race' }) });
    expect(res.status).toBe(404);
  });

  it('describes campaign.deleted in French generically', () => {
    expect(describeActivityActionFr('campaign.deleted')).toBe('Campagne supprimée');
  });
});
