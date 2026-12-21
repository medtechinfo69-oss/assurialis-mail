import { describe, expect, it } from 'vitest';
import { analyzeSmsRisk } from '../src/lib/sms-analysis';

describe('SMS spam risk analysis', () => {
  it('allows a normal message with a correctly formatted sender', () => {
    const result = analyzeSmsRisk({ message: 'Bonjour, votre dossier est prêt. Consultez notre site officiel.', senderId: 'Assurialis' });
    expect(result.decision).toBe('send');
    expect(result.score).toBeGreaterThanOrEqual(70);
    expect(result.checks.find((check) => check.id === 'sender')?.status).toBe('pass');
  });

  it('flags common high-pressure spam phrases and URL shorteners for rejection', () => {
    const result = analyzeSmsRisk({ message: 'URGENT! Cliquez ici bit.ly/x pour réclamer votre prize!!!', senderId: 'Assurialis' });
    expect(result.decision).toBe('reject');
    expect(result.triggersFound.length).toBeGreaterThan(0);
    expect(result.checks.some((check) => check.id === 'short-links' && check.status === 'fail')).toBe(true);
  });

  it('blocks invalid sender IDs from the send recommendation', () => {
    const result = analyzeSmsRisk({ message: 'Votre rendez-vous est confirmé.', senderId: 'Assurialis-!!' });
    expect(result.decision).not.toBe('send');
    expect(result.checks.find((check) => check.id === 'sender')?.status).toBe('fail');
  });

  it('returns a reject decision for an empty draft', () => {
    const result = analyzeSmsRisk({ message: '  ', senderId: 'Assurialis' });
    expect(result.decision).toBe('reject');
    expect(result.score).toBe(0);
  });
});
