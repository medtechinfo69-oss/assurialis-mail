export type TrackingDevice = 'Mobile' | 'Tablette' | 'Bureau' | 'Proxy / Bot' | 'Inconnu';

export type ClientTrackingInfo = {
  device: TrackingDevice;
  emailClient: string;
  isMachineOpen: boolean;
};

export type GeoTrackingInfo = {
  country: string | null;
  city: string | null;
  region: string | null;
};

export function detectClientInfo(userAgent: string | null | undefined): ClientTrackingInfo {
  const ua = (userAgent ?? '').trim();
  if (!ua) {
    return { device: 'Inconnu', emailClient: 'Inconnu', isMachineOpen: false };
  }

  // Known email image proxies / Apple Mail Privacy Protection signatures
  if (/GoogleImageProxy/i.test(ua)) {
    return { device: 'Proxy / Bot', emailClient: 'Gmail (Proxy)', isMachineOpen: false };
  }
  if (/YahooMailProxy/i.test(ua)) {
    return { device: 'Proxy / Bot', emailClient: 'Yahoo Mail (Proxy)', isMachineOpen: false };
  }
  if (/AppleMail|Apple\s*Mail/i.test(ua)) {
    return { device: 'Proxy / Bot', emailClient: 'Apple Mail (MPP)', isMachineOpen: true };
  }
  // Apple MPP fetches tracking pixels from a bare "Mozilla/5.0" or generic AppleWebKit proxy without Safari/Chrome/Firefox/Edg tokens
  if (
    /^Mozilla\/5\.0$/i.test(ua) ||
    (/Macintosh.*AppleWebKit/i.test(ua) && !/(Safari|Chrome|Firefox|Edg|OPR)\//i.test(ua) && !/iPhone|iPad/i.test(ua))
  ) {
    return { device: 'Proxy / Bot', emailClient: 'Apple Mail (MPP)', isMachineOpen: true };
  }
  if (/Barracuda|Mimecast|Proofpoint|Symantec|SpamAssassin|bot|crawler|spider|preview|Scanner/i.test(ua)) {
    return { device: 'Proxy / Bot', emailClient: 'Scanner sécurité', isMachineOpen: true };
  }

  let emailClient = 'Autre client';
  if (/Microsoft Outlook|MSOffice|Outlook-iOS|Outlook-Android/i.test(ua)) emailClient = 'Outlook';
  else if (/Thunderbird/i.test(ua)) emailClient = 'Thunderbird';
  else if (/CriOS|Chrome\//i.test(ua) && !/Edg\//i.test(ua) && !/OPR\//i.test(ua)) emailClient = 'Chrome / Webmail';
  else if (/Edg\//i.test(ua)) emailClient = 'Edge / Webmail';
  else if (/Firefox\//i.test(ua)) emailClient = 'Firefox / Webmail';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) emailClient = 'Safari / Webmail';
  else if (/iPhone|iPad|iPod/i.test(ua)) emailClient = 'iOS Mail';
  else if (/Android/i.test(ua)) emailClient = 'Android Mail';

  let device: TrackingDevice = 'Bureau';
  if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
    device = 'Tablette';
  } else if (/iPhone|iPod|Mobile|Android|Outlook-iOS|Outlook-Android/i.test(ua)) {
    device = 'Mobile';
  }

  return { device, emailClient, isMachineOpen: false };
}

function decodeGeoHeader(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 100) return null;
  try {
    return decodeURIComponent(trimmed).slice(0, 80);
  } catch {
    return trimmed.slice(0, 80);
  }
}

export function extractGeoInfo(headers: Headers): GeoTrackingInfo {
  const rawCountry = headers.get('x-vercel-ip-country')?.trim().toUpperCase() || null;
  const country = rawCountry && /^[A-Z]{2}$/.test(rawCountry) ? rawCountry : null;
  return {
    country,
    city: decodeGeoHeader(headers.get('x-vercel-ip-city')),
    region: decodeGeoHeader(headers.get('x-vercel-ip-country-region')),
  };
}
