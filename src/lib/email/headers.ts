/** Headers shared by the campaign delivery pipeline. Callers must pass a branded HTTPS unsubscribe URL. */
export function buildComplianceHeaders({
  replyTo,
  unsubscribeUrl,
  unsubscribeMailto,
}: { replyTo?: string | null; unsubscribeUrl: string; unsubscribeMailto?: string | null }) {
  const url = new URL(unsubscribeUrl);
  if (url.protocol !== 'https:') throw new Error('Le lien de désinscription doit utiliser HTTPS.');
  const listUnsubscribe = [unsubscribeMailto, unsubscribeUrl].filter(Boolean).map((value) => `<${value}>`).join(', ');
  return {
    ...(replyTo ? { 'Reply-To': replyTo } : {}),
    'List-Unsubscribe': listUnsubscribe,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  };
}
