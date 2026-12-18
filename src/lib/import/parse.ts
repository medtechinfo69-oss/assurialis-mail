import Papa from 'papaparse';
import * as XLSX from '@e965/xlsx';

export interface ColumnMap {
  email: number;
  nom: number;
  prenom: number;
  phoneNumber?: number | null;
  hasHeader: boolean;
}

export interface ImportRow {
  rowNumber: number;
  email: string;
  nom: string;
  prenom: string;
  phoneNumber?: string | null;
}

export function parseSpreadsheetRows(bytes: Uint8Array | ArrayBuffer, filename: string): unknown[][] {
  const extension = filename.toLowerCase().split('.').pop();
  if (extension === 'csv') {
    const decoded = typeof bytes === 'string'
      ? bytes
      : new TextDecoder('utf-8', { fatal: false }).decode(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
    const text = decoded.replace(/^\uFEFF/, '');
    const parsed = Papa.parse<unknown[]>(text, { skipEmptyLines: 'greedy', dynamicTyping: false });
    if (parsed.errors.length && !parsed.data.length) throw new Error(`CSV illisible : ${parsed.errors[0]?.message ?? 'format inconnu'}`);
    return parsed.data;
  }
  if (!['xlsx', 'xls'].includes(extension ?? '')) {
    throw new Error('Format non pris en charge. Utilisez un fichier .csv ou .xlsx.');
  }
  const workbook = XLSX.read(bytes, { type: 'array', cellDates: false, raw: false });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) throw new Error('Le fichier ne contient aucune feuille.');
  return XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[firstSheet], {
    header: 1,
    defval: '',
    raw: false,
    blankrows: true,
  });
}

function normaliseHeader(value: unknown) {
  return String(value ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

const HEADER_ALIASES = {
  email: ['email', 'courriel', 'e-mail', 'mail', 'adresseemail', 'adressemail'],
  nom: ['nom', 'lastname', 'familyname', 'surname', 'nomdefamille'],
  prenom: ['prenom', 'firstname', 'givenname', 'first'],
  phoneNumber: ['telephone', 'phone', 'phonenumber', 'mobile', 'tel', 'numeroportable'],
};

export function autoDetectColumnMap(headers: unknown[]): Partial<ColumnMap> {
  const normalized = headers.map(normaliseHeader);
  const find = (field: keyof typeof HEADER_ALIASES) => normalized.findIndex((header) => HEADER_ALIASES[field].includes(header));
  const email = find('email');
  const nom = find('nom');
  const prenom = find('prenom');
  const phoneNumber = find('phoneNumber');
  return {
    ...(email >= 0 ? { email } : {}),
    ...(nom >= 0 ? { nom } : {}),
    ...(prenom >= 0 ? { prenom } : {}),
    ...(phoneNumber >= 0 ? { phoneNumber } : {}),
    hasHeader: true,
  };
}

function cellString(value: unknown) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function mapSpreadsheetRows(rows: unknown[][], mapping: ColumnMap): ImportRow[] {
  const firstDataRow = mapping.hasHeader ? 1 : 0;
  const results: ImportRow[] = [];
  for (let index = firstDataRow; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    const email = cellString(row[mapping.email]);
    const nom = cellString(row[mapping.nom]);
    const prenom = cellString(row[mapping.prenom]);
    const rawPhone = mapping.phoneNumber == null ? '' : cellString(row[mapping.phoneNumber]);
    const phoneNumber = /^\+[1-9]\d{7,14}$/.test(rawPhone) ? rawPhone : null;
    results.push({ rowNumber: index + 1, email, nom, prenom, phoneNumber });
  }
  return results;
}

export function splitIntoBatches<T>(rows: T[], batchSize = 1000): T[][] {
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new Error('La taille du lot doit être un entier positif.');
  const chunks: T[][] = [];
  for (let index = 0; index < rows.length; index += batchSize) {
    chunks.push(rows.slice(index, index + batchSize));
  }
  return chunks;
}

export function previewRows(rows: unknown[][], mapping?: Partial<ColumnMap>, limit = 20) {
  const headers = (rows[0] ?? []).map((value, index) => cellString(value) || `Colonne ${index + 1}`);
  const detected = mapping ?? autoDetectColumnMap(rows[0] ?? []);
  const dataStart = detected.hasHeader === false ? 0 : 1;
  return {
    headers,
    preview: rows.slice(dataStart, dataStart + limit).map((row) => headers.map((_, index) => cellString(row?.[index]))),
    suggestedMapping: detected,
    totalRows: Math.max(0, rows.length - dataStart),
  };
}
