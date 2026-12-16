import { describe, expect, it } from 'vitest';
import {
  computeCampaignDeliveryProgress,
  computeQuotaRemaining,
  describeActivityActionFr,
  describeCampaignEventFr,
  estimateEtaMinutes,
  formatRelativeTimeFr,
} from '@/lib/live-metrics';

describe('live-metrics', () => {
  it('counts down remaining quota accurately from 400 to 399 to 0', () => {
    expect(computeQuotaRemaining(400, 0)).toBe(400);
    expect(computeQuotaRemaining(400, 1)).toBe(399);
    expect(computeQuotaRemaining(400, 400)).toBe(0);
    expect(computeQuotaRemaining(400, 425)).toBe(0);
    expect(computeQuotaRemaining(-10, 5)).toBe(0);
  });

  it('computes remaining recipients using exact delivery statuses when available', () => {
    const start = computeCampaignDeliveryProgress({
      status: 'SENDING',
      totalRecipients: 400,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      deliveryStatuses: { PENDING: 400 },
    });
    expect(start).toEqual({ pendingCount: 400, inFlightCount: 0, remainingCount: 400, progressPct: 0 });

    const afterOne = computeCampaignDeliveryProgress({
      status: 'SENDING',
      totalRecipients: 400,
      sentCount: 1,
      failedCount: 0,
      skippedCount: 0,
      deliveryStatuses: { PENDING: 398, SENDING: 1, SENT: 1 },
    });
    expect(afterOne).toEqual({ pendingCount: 398, inFlightCount: 1, remainingCount: 399, progressPct: 0 });

    const halfway = computeCampaignDeliveryProgress({
      status: 'SENDING',
      totalRecipients: 400,
      sentCount: 200,
      failedCount: 0,
      skippedCount: 0,
      deliveryStatuses: { PENDING: 200, SENT: 200 },
    });
    expect(halfway).toEqual({ pendingCount: 200, inFlightCount: 0, remainingCount: 200, progressPct: 50 });

    const done = computeCampaignDeliveryProgress({
      status: 'COMPLETED',
      totalRecipients: 400,
      sentCount: 399,
      failedCount: 1,
      skippedCount: 0,
      deliveryStatuses: { SENT: 399, FAILED: 1 },
    });
    expect(done).toEqual({ pendingCount: 0, inFlightCount: 0, remainingCount: 0, progressPct: 100 });
  });

  it('falls back to totalRecipients minus processed while PREPARE has not written delivery rows yet', () => {
    const preparing = computeCampaignDeliveryProgress({
      status: 'SCHEDULED',
      totalRecipients: 400,
      sentCount: 0,
      failedCount: 0,
      skippedCount: 0,
      deliveryStatuses: {},
    });
    expect(preparing).toEqual({ pendingCount: 400, inFlightCount: 0, remainingCount: 400, progressPct: 0 });
  });

  it('estimates ETA and formats French labels cleanly', () => {
    expect(estimateEtaMinutes(0, 10)).toBe(0);
    expect(estimateEtaMinutes(400, 0)).toBeNull();
    expect(estimateEtaMinutes(399, 20)).toBe(20);
    expect(estimateEtaMinutes(5, 20)).toBe(1);

    const now = Date.parse('2026-12-15T12:00:30Z');
    expect(formatRelativeTimeFr('2026-12-15T12:00:28Z', now)).toBe('À l’instant');
    expect(formatRelativeTimeFr('2026-12-15T12:00:10Z', now)).toBe('Il y a 20 s');
    expect(formatRelativeTimeFr('2026-12-15T11:55:30Z', now)).toBe('Il y a 5 min');
    expect(describeCampaignEventFr('OPEN')).toBe('Ouverture observée');
    expect(describeActivityActionFr('campaign.scheduled')).toBe('Campagne lancée / programmée');
  });
});
