import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function initials(first?: string | null, last?: string | null) {
  const parts = [first, last].filter(Boolean).map((part) => part!.trim()).filter(Boolean);
  if (!parts.length) return 'AS';
  return parts.map((part) => part[0]).join('').slice(0, 2).toUpperCase();
}

export function formatDate(date?: string | Date | null, options: Intl.DateTimeFormatOptions = {}) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', ...options }).format(new Date(date));
}
