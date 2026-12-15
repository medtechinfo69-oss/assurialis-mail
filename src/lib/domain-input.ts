/** Browser-safe validation used by the domain form; server routes repeat validation before persistence. */
export function normalizeDomainName(input: string) {
  const source = input.trim().toLowerCase().replace(/\.$/, '');
  if (!source || source.includes('://') || /[\/:@?#\\]/.test(source)) {
    throw new Error('Saisissez un nom de domaine simple, sans protocole ni chemin.');
  }
  let ascii: string;
  try { ascii = new URL(`http://${source}`).hostname.toLowerCase().replace(/\.$/, ''); }
  catch { throw new Error('Nom de domaine invalide.'); }
  if (!ascii || ascii.length > 253 || !ascii.includes('.')) throw new Error('Nom de domaine invalide.');
  const labels = ascii.split('.');
  if (labels.some((label) => label.length < 1 || label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) {
    throw new Error('Nom de domaine invalide.');
  }
  return ascii;
}
