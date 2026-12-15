import { ContactStatus } from '@prisma/client';
import disposableDomainList from 'disposable-email-domains';
import disposableWildcardList from 'disposable-email-domains/wildcard.json';

export const CONTACT_STATUSES: ContactStatus[] = ['ACTIVE', 'UNSUBSCRIBED', 'BOUNCED', 'COMPLAINED'];

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

export function isValidEmail(value: string) {
  const email = normalizeEmail(value);
  if (email.length > 320 || email.length < 5 || /\s/.test(email)) return false;
  const [local, domain, ...rest] = email.split('@');
  if (!local || !domain || rest.length > 0 || local.length > 64 || domain.length > 255) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i.test(local)) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  return labels.every((label) => label.length > 0 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label));
}

const ROLE_LOCALS = new Set([
  'admin', 'administrator', 'info', 'information', 'contact', 'contacts', 'support', 'help',
  'sales', 'commercial', 'service', 'services', 'billing', 'facturation', 'compta', 'finance',
  'security', 'abuse', 'postmaster', 'webmaster', 'hostmaster', 'marketing', 'presse',
  'press', 'hello', 'bonjour', 'noreply', 'no-reply', 'do-not-reply', 'newsletter', 'office',
]);

export function isRoleAddress(value: string) {
  const local = normalizeEmail(value).split('@')[0] ?? '';
  return ROLE_LOCALS.has(local.split(/[+._-]/)[0] ?? local) || ROLE_LOCALS.has(local);
}

const DISPOSABLE_DOMAINS = new Set(disposableDomainList);
const DISPOSABLE_WILDCARDS = new Set(disposableWildcardList);

export function isDisposableEmail(value: string) {
  const domain = normalizeEmail(value).split('@')[1] ?? '';
  if (DISPOSABLE_DOMAINS.has(domain)) return true;
  return Array.from(DISPOSABLE_WILDCARDS).some((suffix) => domain === suffix || domain.endsWith(`.${suffix}`));
}

export function displayName(contact: { prenom?: string | null; nom?: string | null }) {
  const fullName = [contact.prenom, contact.nom].filter(Boolean).join(' ').trim();
  return fullName || 'Sans nom';
}

export function csvEscape(value: unknown) {
  const raw = value == null ? '' : String(value);
  // Neutralize spreadsheet formula prefixes for safe CSV opening in Excel/LibreOffice.
  const text = /^[\s]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${text.replace(/"/g, '""')}"`;
}
