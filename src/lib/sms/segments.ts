const GSM_BASIC = new Set(Array.from('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'));
const GSM_EXT = new Set(Array.from('^{}\\[~]|€'));
export function smsSegments(text: string) {
  let septets = 0;
  let gsm = true;
  for (const char of text) {
    if (GSM_BASIC.has(char)) septets += 1;
    else if (GSM_EXT.has(char)) septets += 2;
    else { gsm = false; break; }
  }
  if (gsm) return { encoding: 'GSM-7' as const, units: septets, segments: septets <= 160 ? 1 : Math.ceil(septets / 153), capacity: septets <= 160 ? 160 : 153 };
  const units = text.length;
  return { encoding: 'Unicode' as const, units, segments: units <= 70 ? 1 : Math.ceil(units / 67), capacity: units <= 70 ? 70 : 67 };
}
