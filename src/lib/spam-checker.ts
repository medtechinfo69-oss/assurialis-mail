export type SpamCheckStatus = 'pass' | 'warn' | 'fail';

export type SpamCheckItem = {
  id: string;
  category: 'Objet' | 'Contenu' | 'Liens & RGPD' | 'Authentification';
  label: string;
  status: SpamCheckStatus;
  impact: number; // negative points deducted from 100
  detail: string;
  suggestion: string | null;
};

export type SpamAnalysisInput = {
  subject: string;
  preheader?: string;
  bodyText: string;
  fromEmail?: string;
  fromName?: string;
  hasUnsubscribe?: boolean;
  senderDomainVerified?: boolean | null;
  isConsumerMailbox?: boolean;
  hasSmtpAccount?: boolean;
  imageCount?: number;
};

export type SpamAnalysisResult = {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  level: 'excellent' | 'good' | 'warning' | 'danger';
  summary: string;
  triggersFound: string[];
  stats: {
    subjectLength: number;
    preheaderLength: number;
    wordCount: number;
    linkCount: number;
    httpLinks: number;
    shortenerLinks: number;
    uppercaseRatio: number;
    exclamationCount: number;
  };
  checks: SpamCheckItem[];
};

const SPAM_TRIGGERS_FR = [
  'gratuit', '100% gratuit', 'offre exceptionnelle', 'urgent', 'agissez maintenant',
  'cliquez ici', 'gagnez', 'gagné', 'félicitations', 'remboursement garanti',
  'sans risque', 'crédit facile', 'argent facile', 'exclusif', 'dernière chance',
  'ne manquez pas', 'promotion exceptionnelle', 'cadeau offert', 'jackpot',
  'virement immédiat', 'garanti à 100%', 'offre limitée', 'achetez maintenant',
];

const SPAM_TRIGGERS_EN = [
  'free', 'act now', 'limited time', 'guaranteed', 'winner', 'congratulations',
  'click here', 'risk free', 'no obligation', 'buy now', 'make money',
  'cash bonus', 'double your', 'urgent', '100% free', 'claim now',
];

const SHORTENER_RE = /https?:\/\/(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|shorturl\.at)\//gi;
const URL_RE = /https?:\/\/[^\s<>"')]+/gi;

export function extractBodyTextFromBlocks(
  blocks: Array<{ type: string; text?: string; url?: string }>,
): string {
  return blocks
    .map((block) => {
      if (block.type === 'button') return `${block.text ?? ''} ${block.url ?? ''}`.trim();
      return block.text ?? '';
    })
    .filter(Boolean)
    .join('\n\n');
}

export function analyzeSpamRisk(input: SpamAnalysisInput): SpamAnalysisResult {
  const subject = (input.subject ?? '').trim();
  const preheader = (input.preheader ?? '').trim();
  const body = (input.bodyText ?? '').trim();
  const combinedLower = `${subject} ${preheader} ${body}`.toLocaleLowerCase('fr');
  const checks: SpamCheckItem[] = [];
  let score = 100;

  const push = (item: SpamCheckItem) => {
    score = Math.max(0, Math.min(100, score + item.impact));
    checks.push(item);
  };

  // 1. Subject length
  const subjectLength = subject.length;
  if (!subjectLength) {
    push({
      id: 'subject-length', category: 'Objet', label: 'Objet manquant',
      status: 'fail', impact: -25,
      detail: 'Un e-mail sans objet est très souvent filtré comme spam.',
      suggestion: 'Ajoutez un objet clair entre 28 et 60 caractères.',
    });
  } else if (subjectLength >= 25 && subjectLength <= 65) {
    push({
      id: 'subject-length', category: 'Objet', label: 'Longueur de l’objet idéale',
      status: 'pass', impact: 0,
      detail: `${subjectLength} caractères : parfait pour l’affichage mobile et bureau.`,
      suggestion: null,
    });
  } else if (subjectLength < 25) {
    push({
      id: 'subject-length', category: 'Objet', label: 'Objet un peu court',
      status: 'warn', impact: -5,
      detail: `${subjectLength} caractères. Les objets trop courts manquent souvent de contexte.`,
      suggestion: 'Précisez le bénéfice client (ex. « Votre point assurance habitation 2026 »).',
    });
  } else {
    push({
      id: 'subject-length', category: 'Objet', label: 'Objet long (risque de troncature)',
      status: 'warn', impact: -6,
      detail: `${subjectLength} caractères : peut être coupé sur smartphone.`,
      suggestion: 'Visez 60 caractères maximum pour un affichage complet.',
    });
  }

  // 2. Preheader
  const preheaderLength = preheader.length;
  if (preheaderLength >= 20 && preheaderLength <= 130) {
    push({
      id: 'preheader', category: 'Objet', label: 'Pré-en-tête optimisé',
      status: 'pass', impact: 0,
      detail: `${preheaderLength} caractères : complète efficacement votre objet.`,
      suggestion: null,
    });
  } else {
    push({
      id: 'preheader', category: 'Objet', label: 'Pré-en-tête absent ou trop court',
      status: 'warn', impact: -4,
      detail: preheaderLength ? `${preheaderLength} caractères.` : 'Aucun pré-en-tête renseigné.',
      suggestion: 'Ajoutez une phrase d’accroche de 40 à 100 caractères visible dans la boîte de réception.',
    });
  }

  // 3. Misleading RE: / FW: prefix
  if (/^(re|fw|fwd|tr)\s*:/i.test(subject)) {
    push({
      id: 'subject-prefix', category: 'Objet', label: 'Préfixe trompeur détecté (RE:/FW:)',
      status: 'fail', impact: -14,
      detail: 'Simuler une réponse existante déclenche fréquemment les filtres anti-spam.',
      suggestion: 'Retirez « RE: », « FW: » ou « TR: » de l’objet.',
    });
  }

  // 4. Uppercase ratio & punctuation in subject/body
  const letters = subject.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  const upperLetters = subject.replace(/[^A-ZÀ-Þ]/g, '');
  const uppercaseRatio = letters.length > 0 ? Math.round((upperLetters.length / letters.length) * 100) : 0;
  const exclamationCount = (`${subject} ${body}`.match(/!/g) ?? []).length;

  if (uppercaseRatio > 45 && letters.length >= 6) {
    push({
      id: 'subject-caps', category: 'Objet', label: 'Trop de MAJUSCULES dans l’objet',
      status: 'fail', impact: -12,
      detail: `${uppercaseRatio} % de lettres en majuscules.`,
      suggestion: 'Écrivez votre objet en casse normale pour éviter l’aspect promotionnel agressif.',
    });
  } else {
    push({
      id: 'subject-caps', category: 'Objet', label: 'Casse de l’objet équilibrée',
      status: 'pass', impact: 0,
      detail: `${uppercaseRatio} % de majuscules.`,
      suggestion: null,
    });
  }

  if (exclamationCount >= 4 || /[!?]{2,}/.test(`${subject} ${body}`)) {
    push({
      id: 'punctuation', category: 'Contenu', label: 'Ponctuation excessive (! / ?)',
      status: 'warn', impact: -9,
      detail: `${exclamationCount} point(s) d’exclamation ou répétitions détecté(s).`,
      suggestion: 'Limitez-vous à 1 point d’exclamation maximum et évitez « !! » ou « ?! ».',
    });
  }

  // 5. Spam trigger words (FR + EN)
  const triggersFound = Array.from(
    new Set(
      [...SPAM_TRIGGERS_FR, ...SPAM_TRIGGERS_EN].filter((phrase) => combinedLower.includes(phrase)),
    ),
  );
  if (triggersFound.length === 0) {
    push({
      id: 'triggers', category: 'Contenu', label: 'Aucun mot à risque détecté',
      status: 'pass', impact: 0,
      detail: 'Le vocabulaire est professionnel et adapté au courtage en assurance.',
      suggestion: null,
    });
  } else if (triggersFound.length <= 2) {
    push({
      id: 'triggers', category: 'Contenu', label: `${triggersFound.length} expression(s) sensible(s)`,
      status: 'warn', impact: -8 * triggersFound.length,
      detail: `Détecté : ${triggersFound.join(', ')}.`,
      suggestion: 'Reformulez avec des termes factuels et sobres (ex. « sans frais », « disponible », « devis personnalisé »).',
    });
  } else {
    push({
      id: 'triggers', category: 'Contenu', label: `${triggersFound.length} expressions à risque spam`,
      status: 'fail', impact: -Math.min(28, 7 * triggersFound.length),
      detail: `Détecté : ${triggersFound.slice(0, 8).join(', ')}.`,
      suggestion: 'Supprimez les formulations d’urgence ou de promesse excessive.',
    });
  }

  // 6. Currency symbols spam check
  if (/[€$]{2,}/.test(`${subject} ${body}`)) {
    push({
      id: 'currency-spam', category: 'Contenu', label: 'Symboles monétaires répétés',
      status: 'fail', impact: -10,
      detail: 'La répétition de « €€ » ou « $$ » est pénalisée par les filtres anti-spam.',
      suggestion: 'Remplacez par un montant clair ou une formulation sobre.',
    });
  }

  // 7. Word count & content density
  const words = body.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  if (wordCount >= 40 && wordCount <= 550) {
    push({
      id: 'word-count', category: 'Contenu', label: 'Volume de texte équilibré',
      status: 'pass', impact: 0,
      detail: `${wordCount} mots : bon ratio lecture / délivrabilité.`,
      suggestion: null,
    });
  } else if (wordCount < 40) {
    push({
      id: 'word-count', category: 'Contenu', label: 'Contenu texte trop court',
      status: 'warn', impact: -8,
      detail: `${wordCount} mot(s). Un message très court ressemble à un hameçonnage ou à un e-mail 100 % image.`,
      suggestion: 'Rédigez au moins 40 à 120 mots de contexte utile pour votre client.',
    });
  } else {
    push({
      id: 'word-count', category: 'Contenu', label: 'Message très long',
      status: 'warn', impact: -4,
      detail: `${wordCount} mots : risque d’écrêtage Gmail (> 102 Ko HTML).`,
      suggestion: 'Allez à l’essentiel et renvoyez les détails vers une page HTTPS.',
    });
  }

  // 8. Links analysis
  const urls = body.match(URL_RE) ?? [];
  const linkCount = urls.length;
  const httpLinks = urls.filter((u) => u.startsWith('http://')).length;
  const shortenerLinks = (body.match(SHORTENER_RE) ?? []).length;

  if (httpLinks > 0) {
    push({
      id: 'https-links', category: 'Liens & RGPD', label: `${httpLinks} lien(s) non sécurisé(s) (HTTP)`,
      status: 'fail', impact: -16,
      detail: 'Les liens http:// sans chiffrement sont fortement pénalisés.',
      suggestion: 'Passez tous vos liens en https://.',
    });
  } else if (linkCount > 0) {
    push({
      id: 'https-links', category: 'Liens & RGPD', label: 'Tous les liens utilisent HTTPS',
      status: 'pass', impact: 0,
      detail: `${linkCount} lien(s) sécurisé(s) détecté(s).`,
      suggestion: null,
    });
  }

  if (shortenerLinks > 0) {
    push({
      id: 'shorteners', category: 'Liens & RGPD', label: 'Raccourcisseur d’URL détecté',
      status: 'fail', impact: -18,
      detail: 'bit.ly, tinyurl.com ou t.co déclenchent souvent un blocage anti-phishing.',
      suggestion: 'Utilisez toujours l’URL complète et officielle d’Assurialis.',
    });
  }

  if (linkCount > 8) {
    push({
      id: 'link-density', category: 'Liens & RGPD', label: 'Nombre élevé de liens',
      status: 'warn', impact: -6,
      detail: `${linkCount} liens dans le message.`,
      suggestion: 'Privilégiez 1 à 3 appels à l’action clairs pour maximiser vos clics et la délivrabilité.',
    });
  }

  // 9. Image count vs text
  const imageCount = input.imageCount ?? 0;
  if (imageCount > 0 && wordCount < 35) {
    push({
      id: 'image-ratio', category: 'Contenu', label: 'Ratio image/texte défavorable',
      status: 'warn', impact: -10,
      detail: `${imageCount} image(s) pour seulement ${wordCount} mot(s).`,
      suggestion: 'Ajoutez du texte lisible autour de vos visuels pour les filtres et lecteurs sans images.',
    });
  }

  // 10. Unsubscribe compliance (Assurialis campaigns inject it automatically!)
  const hasUnsub = input.hasUnsubscribe !== false;
  if (hasUnsub) {
    push({
      id: 'unsubscribe', category: 'Liens & RGPD', label: 'Lien & en-tête de désinscription RGPD',
      status: 'pass', impact: 0,
      detail: 'Les campagnes Assurialis incluent automatiquement List-Unsubscribe (RFC 8058) et un lien visible.',
      suggestion: null,
    });
  } else {
    push({
      id: 'unsubscribe', category: 'Liens & RGPD', label: 'Lien de désinscription manquant',
      status: 'fail', impact: -18,
      detail: 'Obligatoire pour Gmail/Yahoo et le RGPD.',
      suggestion: 'Activez le pied de page de désinscription automatique.',
    });
  }

  // 11. Authentication / Sender readiness
  if (input.senderDomainVerified === true) {
    push({
      id: 'dns-auth', category: 'Authentification', label: 'Domaine authentifié (SPF / DKIM / DMARC)',
      status: 'pass', impact: 0,
      detail: 'Votre domaine d’expédition dispose des enregistrements DNS requis.',
      suggestion: null,
    });
  } else if (input.isConsumerMailbox) {
    push({
      id: 'dns-auth', category: 'Authentification', label: 'Boîte personnelle détectée (ex. Gmail)',
      status: 'warn', impact: -10,
      detail: 'Idéal pour les tests et petits envois (< 400/jour), mais moins fiable pour les campagnes marketing de masse.',
      suggestion: 'Pour de gros volumes, utilisez un domaine personnalisé vérifié (Brevo, OVH, Workspace ou Amazon SES).',
    });
  } else if (input.hasSmtpAccount) {
    push({
      id: 'dns-auth', category: 'Authentification', label: 'Compte SMTP configuré',
      status: 'warn', impact: -4,
      detail: 'Pensez à vérifier SPF, DKIM et DMARC de votre domaine dans « Domaines & expéditeurs ».',
      suggestion: 'Lancez un contrôle DNS avant une campagne importante.',
    });
  } else if (input.senderDomainVerified === false) {
    push({
      id: 'dns-auth', category: 'Authentification', label: 'Domaine non encore vérifié',
      status: 'warn', impact: -12,
      detail: 'Sans SPF/DKIM/DMARC vérifiés, Gmail et Outlook classent plus facilement en spam.',
      suggestion: 'Finalisez la vérification dans « Domaines & expéditeurs ».',
    });
  }

  let grade: SpamAnalysisResult['grade'] = 'A';
  let level: SpamAnalysisResult['level'] = 'excellent';
  let summary = 'Excellent score : votre e-mail présente un très faible risque d’atterrir en spam.';
  if (score < 45) {
    grade = 'F';
    level = 'danger';
    summary = 'Risque élevé : corrigez impérativement les alertes rouges avant d’envoyer.';
  } else if (score < 65) {
    grade = 'D';
    level = 'danger';
    summary = 'Score fragile : plusieurs signaux risquent de déclencher les filtres anti-spam.';
  } else if (score < 80) {
    grade = 'C';
    level = 'warning';
    summary = 'Score moyen : quelques ajustements simples amélioreront nettement la délivrabilité.';
  } else if (score < 92) {
    grade = 'B';
    level = 'good';
    summary = 'Bon score : votre message est sain, avec de légères pistes d’optimisation.';
  }

  return {
    score,
    grade,
    level,
    summary,
    triggersFound,
    stats: {
      subjectLength,
      preheaderLength,
      wordCount,
      linkCount,
      httpLinks,
      shortenerLinks,
      uppercaseRatio,
      exclamationCount,
    },
    checks,
  };
}
