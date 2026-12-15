import { domainToASCII } from 'node:url';
import { resolveCname, resolveTxt } from 'node:dns/promises';

export type DomainPurpose = 'SPF' | 'DKIM' | 'DMARC' | 'TRACKING' | 'BIMI';
export type ManualDkimRecord = { host: string; type: 'TXT' | 'CNAME'; value: string };
export type DnsRecord = {
  key: string;
  purpose: DomainPurpose;
  type: 'TXT' | 'CNAME';
  host: string;
  queryName: string;
  value: string;
  required: boolean;
  available: boolean;
  hint?: string;
};
export type DnsCheck = {
  key: string;
  purpose: DomainPurpose;
  ok: boolean;
  actual: string[];
  expected: string;
  available: boolean;
  checkedAt: string;
  error?: string;
};

export function normalizeDomainName(input: string) {
  const source = input.trim().toLowerCase().replace(/\.$/, '');
  if (!source || source.includes('://') || source.includes('/') || source.includes(':') || source.includes('@')) {
    throw new Error('Saisissez un nom de domaine simple, sans protocole ni chemin.');
  }
  const ascii = domainToASCII(source);
  if (!ascii || ascii.length > 253 || !ascii.includes('.')) throw new Error('Nom de domaine invalide.');
  const labels = ascii.split('.');
  if (labels.some((label) => label.length < 1 || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error('Nom de domaine invalide.');
  }
  return ascii;
}

export function normalizeDnsName(input: string) {
  const source = input.trim().toLowerCase().replace(/\.$/, '');
  const ascii = domainToASCII(source);
  if (!ascii || ascii.length > 253 || !ascii.includes('.')) throw new Error('Nom d’hôte DNS invalide.');
  const labels = ascii.split('.');
  if (labels.some((label) => label.length < 1 || label.length > 63 || !(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label) || /^_[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)))) {
    throw new Error('Nom d’hôte DNS invalide.');
  }
  return ascii;
}

export function domainFromEmail(input: string) {
  const parts = input.trim().toLowerCase().split('@');
  if (parts.length !== 2 || !parts[0]) throw new Error('Adresse e-mail invalide.');
  return normalizeDomainName(parts[1]!);
}

export function normalizeDnsTarget(input: string) {
  return input.trim().replace(/^"|"$/g, '').toLowerCase().replace(/\.$/, '');
}

export function normalizeDkimRecords(value: unknown, domain: string): ManualDkimRecord[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 10) {
    throw new Error('Ajoutez entre 1 et 10 enregistrements DKIM fournis par votre prestataire.');
  }
  const normalized = value.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('Enregistrement DKIM invalide.');
    const record = item as Record<string, unknown>;
    const type = record.type;
    if (type !== 'TXT' && type !== 'CNAME') throw new Error('Le type DKIM doit être TXT ou CNAME.');
    const rawHost = typeof record.host === 'string' ? record.host.trim().toLowerCase().replace(/\.$/, '') : '';
    const rawValue = typeof record.value === 'string' ? record.value.trim() : '';
    if (!rawHost || !rawValue || rawHost.length > 253 || rawValue.length > 2048) throw new Error('Nom ou valeur DKIM invalide.');
    const host = rawHost === '@' ? domain : rawHost.endsWith(`.${domain}`) ? rawHost : `${rawHost}.${domain}`;
    const queryName = normalizeDnsName(host);
    if (type === 'CNAME') normalizeDomainName(rawValue);
    if (type === 'TXT' && !/^v=DKIM1(?:;|\s)/i.test(rawValue)) throw new Error('Un enregistrement DKIM TXT doit commencer par v=DKIM1;.');
    return { host: queryName, type, value: rawValue } as ManualDkimRecord;
  });
  if (new Set(normalized.map((item) => item.host)).size !== normalized.length) throw new Error('Chaque hôte DKIM doit être unique.');
  return normalized;
}

export function matchesTxtRecord(records: string[], predicate: (record: string) => boolean) {
  return records.some((record) => predicate(record.trim().toLowerCase()));
}

export function matchesCnameRecord(records: string[], expected: string) {
  const target = normalizeDnsTarget(expected);
  return records.some((record) => normalizeDnsTarget(record) === target);
}

export function buildDnsRecords(domain: {
  domain: string;
  dkimTokens: string[];
  manualDkimRecords?: ManualDkimRecord[];
  trackingDomain: string;
  bimiLogoUrl?: string | null;
  bimiVmcUrl?: string | null;
}) : DnsRecord[] {
  const provider = (process.env.MAIL_PROVIDER || 'ses').toLowerCase();
  const smtpInclude = process.env.SMTP_SPF_INCLUDE?.trim().replace(/^include:/i, '');
  const spfInclude = provider === 'smtp' ? smtpInclude : 'amazonses.com';
  const records: DnsRecord[] = [
    {
      key: 'spf', purpose: 'SPF', type: 'TXT', host: '@', queryName: domain.domain,
      value: spfInclude ? `v=spf1 include:${spfInclude} ~all` : '', required: true,
      available: Boolean(spfInclude),
      hint: spfInclude ? 'Si un SPF existe déjà, fusionnez cet include dans l’unique enregistrement SPF ; ne créez jamais un second SPF.' : 'Renseignez SMTP_SPF_INCLUDE avec la valeur fournie par votre prestataire SMTP.',
    },
  ];

  if (provider === 'ses' && domain.dkimTokens.length) {
    domain.dkimTokens.forEach((token, index) => records.push({
      key: `dkim-${index + 1}`, purpose: 'DKIM', type: 'CNAME',
      host: `${token}._domainkey`, queryName: `${token}._domainkey.${domain.domain}`,
      value: `${token}.dkim.amazonses.com`, required: true, available: true,
      hint: 'Enregistrement DKIM généré par Amazon SES.',
    }));
  } else if (provider === 'smtp' && domain.manualDkimRecords?.length) {
    domain.manualDkimRecords.forEach((record, index) => records.push({
      key: `dkim-${index + 1}`, purpose: 'DKIM', type: record.type,
      host: record.host, queryName: record.host, value: record.value,
      required: true, available: true, hint: 'Enregistrement DKIM fourni par votre prestataire SMTP.',
    }));
  } else {
    records.push({
      key: 'dkim', purpose: 'DKIM', type: 'CNAME', host: 'À fournir par le prestataire', queryName: '', value: '',
      required: true, available: false,
      hint: provider === 'ses' ? 'Ajoutez les identifiants SES pour générer les trois CNAME DKIM exacts.' : 'Ajoutez les hôtes, types et valeurs DKIM fournis par votre prestataire SMTP.',
    });
  }

  records.push({
    key: 'dmarc', purpose: 'DMARC', type: 'TXT', host: '_dmarc', queryName: `_dmarc.${domain.domain}`,
    value: `v=DMARC1; p=none; rua=mailto:dmarc@${domain.domain}`, required: true, available: true,
    hint: 'Point de départ en surveillance ; créez la boîte rua ou remplacez-la par un service de rapports avant publication.',
  });

  const trackingTarget = process.env.TRACKING_CNAME_TARGET?.trim();
  records.push({
    key: 'tracking', purpose: 'TRACKING', type: 'CNAME', host: domain.trackingDomain.replace(`.${domain.domain}`, ''),
    queryName: domain.trackingDomain, value: trackingTarget || '', required: false, available: Boolean(trackingTarget),
    hint: trackingTarget ? 'Cible fournie par la configuration du domaine de suivi.' : 'Préparez ce sous-domaine dédié. La cible CNAME exacte sera affichée lors de l’activation du suivi des campagnes ; ne le pointez pas vers une cible devinée.',
  });

  records.push({
    key: 'bimi', purpose: 'BIMI', type: 'TXT', host: 'default._bimi', queryName: `default._bimi.${domain.domain}`,
    value: domain.bimiLogoUrl ? `v=BIMI1; l=${domain.bimiLogoUrl}; a=${domain.bimiVmcUrl ?? ''}` : '',
    required: false, available: Boolean(domain.bimiLogoUrl),
    hint: domain.bimiLogoUrl ? 'BIMI exige un SVG Tiny PS conforme et, selon les boîtes mail, un VMC.' : 'Optionnel : ajoutez une URL de logo SVG conforme et un certificat VMC avant de publier BIMI.',
  });
  return records;
}

async function resolveTxtSafe(name: string) {
  try { return (await resolveTxt(name)).map((parts) => parts.join('')); }
  catch { return []; }
}

async function resolveCnameSafe(name: string) {
  try { return await resolveCname(name); }
  catch { return []; }
}

export async function checkDnsRecords(records: DnsRecord[]): Promise<DnsCheck[]> {
  const checkedAt = new Date().toISOString();
  return Promise.all(records.map(async (record): Promise<DnsCheck> => {
    if (!record.available) return { key: record.key, purpose: record.purpose, ok: false, actual: [], expected: record.value, available: false, checkedAt, error: record.hint };
    if (record.type === 'TXT') {
      const actual = await resolveTxtSafe(record.queryName);
      let ok = false;
      if (record.purpose === 'SPF') {
        const include = record.value.match(/include:([^\s]+)/)?.[1]?.toLowerCase();
        ok = Boolean(include) && matchesTxtRecord(actual, (value) => value.startsWith('v=spf1') && value.includes(`include:${include}`));
      } else if (record.purpose === 'DMARC') ok = matchesTxtRecord(actual, (value) => value.startsWith('v=dmarc1'));
      else if (record.purpose === 'DKIM') ok = matchesTxtRecord(actual, (value) => value.includes(normalizeDnsTarget(record.value)));
      else if (record.purpose === 'BIMI') ok = matchesTxtRecord(actual, (value) => value.startsWith('v=bimi1'));
      return { key: record.key, purpose: record.purpose, ok, actual, expected: record.value, available: true, checkedAt, ...(actual.length ? {} : { error: 'Aucun enregistrement TXT trouvé.' }) };
    }
    const actual = await resolveCnameSafe(record.queryName);
    const ok = matchesCnameRecord(actual, record.value);
    return { key: record.key, purpose: record.purpose, ok, actual, expected: record.value, available: true, checkedAt, ...(actual.length ? {} : { error: 'Aucun enregistrement CNAME trouvé.' }) };
  }));
}

export function getTrackingDomain(domain: string) {
  const configured = process.env.TRACKING_DOMAIN ? normalizeDomainName(process.env.TRACKING_DOMAIN) : '';
  if (configured && configured.endsWith(`.${domain}`)) return configured;
  return normalizeDomainName(`track.${domain}`);
}
