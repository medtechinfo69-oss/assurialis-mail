import { isValidSmsToSenderId, smsSegments } from '@/lib/sms';

export type SmsAnalysisCheck = {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  impact: number;
  detail: string;
};

export type SmsAnalysisResult = {
  score: number;
  level: 'good' | 'warning' | 'danger';
  decision: 'send' | 'review' | 'reject';
  summary: string;
  segments: number;
  checks: SmsAnalysisCheck[];
  triggersFound: string[];
};

const SHORTENER_RE = /\b(?:bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|cutt\.ly)\b/i;
const HIGH_RISK_TERMS = [
  /gagnez\s+(?:un|une|des)/i,
  /urgent(?:e)?\s*[!:]/i,
  /cliquez\s+(?:ici|maintenant)/i,
  /gratuit(?:e|ement)?\s+(?:!!!|imm[eé]diat)/i,
  /votre compte\s+(?:est|sera)\s+(?:bloqu[eé]|suspendu)/i,
  /vous avez gagn[eé]/i,
  /act now/i,
  /claim your prize/i,
];

export function analyzeSmsRisk(input: { message: string; senderId: string }): SmsAnalysisResult {
  const message = input.message.trim();
  const checks: SmsAnalysisCheck[] = [];
  const triggersFound: string[] = [];
  let score = 100;
  const add = (check: SmsAnalysisCheck) => { checks.push(check); score += check.impact; };

  if (isValidSmsToSenderId(input.senderId)) {
    add({ id: 'sender', label: 'Format du Sender ID', status: 'pass', impact: 0, detail: 'Le Sender ID respecte le format SMS.to (lettres, chiffres, espaces; 11 caractères max).' });
  } else {
    add({ id: 'sender', label: 'Format du Sender ID invalide', status: 'fail', impact: -35, detail: 'SMS.to accepte uniquement des lettres, chiffres et espaces, jusqu’à 11 caractères.' });
  }

  if (message.length === 0) {
    add({ id: 'empty', label: 'Message vide', status: 'fail', impact: -100, detail: 'Rédigez le contenu du SMS avant toute analyse.' });
  } else {
    const matches = HIGH_RISK_TERMS.filter((pattern) => pattern.test(message)).map((pattern) => message.match(pattern)?.[0] ?? '').filter(Boolean);
    triggersFound.push(...matches);
    if (matches.length) {
      const penalty = Math.min(matches.length * 12, 36);
      add({ id: 'trigger-words', label: 'Expressions souvent associées aux arnaques', status: matches.length > 1 ? 'fail' : 'warn', impact: -penalty, detail: `${matches.length} expression(s) à risque repérée(s); le contexte compte et cela ne prédit pas à lui seul le filtrage opérateur.` });
    } else {
      add({ id: 'trigger-words', label: 'Pas d’expression à risque connue', status: 'pass', impact: 0, detail: 'Aucune expression fréquente de fraude ou de pression détectée.' });
    }

    if (SHORTENER_RE.test(message)) {
      add({ id: 'short-links', label: 'Lien raccourci détecté', status: 'fail', impact: -22, detail: 'Les liens masqués peuvent être bloqués ou sembler suspects. Préférez votre domaine HTTPS complet.' });
    } else if (/https?:\/\//i.test(message)) {
      const links = message.match(/https?:\/\/[^\s]+/gi) ?? [];
      const penalty = links.length > 2 ? -14 : 0;
      add({ id: 'links', label: `${links.length} lien(s) présent(s)`, status: penalty ? 'warn' : 'pass', impact: penalty, detail: penalty ? 'Plusieurs liens dans un SMS peuvent sembler suspects; gardez uniquement le lien nécessaire.' : 'Aucun raccourcisseur de lien courant détecté. Vérifiez que le domaine est bien à vous.' });
    } else {
      add({ id: 'links', label: 'Aucun lien', status: 'pass', impact: 0, detail: 'Un SMS sans lien réduit le risque de phishing perçu.' });
    }

    const letters = message.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) ?? [];
    const upper = message.match(/[A-ZÀ-ÖØ-Þ]/g) ?? [];
    if (letters.length >= 20 && upper.length / letters.length > 0.65) {
      add({ id: 'caps', label: 'Trop de majuscules', status: 'warn', impact: -12, detail: 'La majorité du texte est en majuscules; cela ressemble à un message agressif ou promotionnel.' });
    } else {
      add({ id: 'caps', label: 'Casse du texte naturelle', status: 'pass', impact: 0, detail: 'Le texte n’est pas écrit majoritairement en majuscules.' });
    }
    if (/!{2,}|\?{3,}|(.)\1{4,}/u.test(message)) {
      add({ id: 'punctuation', label: 'Ponctuation ou caractères répétés', status: 'warn', impact: -10, detail: 'Réduisez les points d’exclamation, caractères répétés ou ponctuation insistante.' });
    } else {
      add({ id: 'punctuation', label: 'Ponctuation sobre', status: 'pass', impact: 0, detail: 'Pas de répétition excessive de signes détectée.' });
    }

    if (message.length > 320) {
      add({ id: 'length', label: 'SMS long / multi-segments', status: 'warn', impact: -8, detail: `${message.length} caractères avant ajout du texte STOP; un SMS long coûte plusieurs segments et doit rester utile.` });
    } else {
      add({ id: 'length', label: 'Longueur concise', status: 'pass', impact: 0, detail: `${message.length} caractères avant ajout automatique de « STOP SMS ».` });
    }
  }

  score = Math.max(0, Math.min(100, score));
  const level = score >= 80 ? 'good' : score >= 55 ? 'warning' : 'danger';
  const decision = score >= 70 ? 'send' : score >= 50 ? 'review' : 'reject';
  const summary = decision === 'send'
    ? 'Peu de signaux de risque détectés. Vérifiez quand même le consentement, le numéro et le contenu.'
    : decision === 'review'
      ? 'Corrigez les points signalés avant l’envoi. Le score est indicatif et ne garantit pas le passage des filtres.'
      : 'Risque élevé ou données d’expédition invalides. Modifiez le message ou le Sender ID avant tout envoi.';
  const textWithOptOut = /STOP SMS/i.test(message) ? message : `${message}\nSTOP SMS`;
  const segments = smsSegments(textWithOptOut).segments;
  return { score, level, decision, summary, segments, checks, triggersFound };
}
