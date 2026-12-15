import { resolveMx } from 'node:dns/promises';
import { isDisposableEmail, isRoleAddress, isValidEmail, normalizeEmail } from '@/lib/contacts';
import type { ImportRow } from './parse';

export type MxCheck = 'VALID' | 'INVALID' | 'UNKNOWN';
export type RowDecision =
  | { kind: 'SKIPPED'; row: ImportRow; reason: string }
  | { kind: 'INVALID'; row: ImportRow; reason: string }
  | { kind: 'CANDIDATE'; row: ImportRow; email: string; mxStatus: 'VALID' | 'UNKNOWN'; roleAddress: boolean; warning?: string };

export function classifySyntax(row: ImportRow): RowDecision | null {
  const email = normalizeEmail(row.email);
  if (!email && !row.nom.trim() && !row.prenom.trim()) return { kind: 'SKIPPED', row, reason: 'Ligne vide.' };
  if (!email) return { kind: 'INVALID', row, reason: 'Adresse e-mail manquante.' };
  if (!isValidEmail(email)) return { kind: 'INVALID', row, reason: 'Format d’adresse e-mail invalide.' };
  if (row.nom.length > 120 || row.prenom.length > 120) return { kind: 'INVALID', row, reason: 'Le nom ou le prénom dépasse la limite de 120 caractères.' };
  if (isDisposableEmail(email)) return { kind: 'INVALID', row, reason: 'Domaine e-mail temporaire ou jetable.' };
  return null;
}

export async function checkDomainMx(domain: string): Promise<MxCheck> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const records = await Promise.race([
      resolveMx(domain),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('DNS_TIMEOUT')), 1200); }),
    ]);
    return records.length > 0 ? 'VALID' : 'INVALID';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'ENOTIMP' || code === 'NXDOMAIN') return 'INVALID';
    if (error instanceof Error && error.message === 'DNS_TIMEOUT') return 'UNKNOWN';
    return 'UNKNOWN';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function mapWithConcurrency<T, R>(items: T[], concurrency: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function validateRows(rows: ImportRow[]): Promise<RowDecision[]> {
  const classified = rows.map((row) => ({ row, syntax: classifySyntax(row) }));
  const domains = Array.from(new Set(classified.filter((item) => !item.syntax).map(({ row }) => normalizeEmail(row.email).split('@')[1]!).filter(Boolean)));
  const mxPairs = await mapWithConcurrency(domains, 40, async (domain) => [domain, await checkDomainMx(domain)] as const);
  const mxByDomain = new Map(mxPairs);
  return classified.map(({ row, syntax }) => {
    if (syntax) return syntax;
    const email = normalizeEmail(row.email);
    const domain = email.split('@')[1]!;
    const mxStatus = mxByDomain.get(domain) ?? 'UNKNOWN';
    if (mxStatus === 'INVALID') return { kind: 'INVALID', row, reason: 'Le domaine ne possède pas de serveur e-mail (MX).' };
    const roleAddress = isRoleAddress(email);
    return {
      kind: 'CANDIDATE',
      row,
      email,
      mxStatus,
      roleAddress,
      ...(mxStatus === 'UNKNOWN' ? { warning: 'Vérification MX indisponible ; adresse importée à surveiller.' } : {}),
    };
  });
}
