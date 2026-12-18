import { GenericHttpSmsProvider, TwilioSmsProvider, VonageSmsProvider, type SmsProvider } from './provider';

export type SmsProviderName = 'twilio' | 'vonage' | 'http';
export function getSmsProvider(name = process.env.SMS_PROVIDER?.trim().toLowerCase() || 'twilio'): SmsProvider {
  if (name === 'twilio') return new TwilioSmsProvider();
  if (name === 'vonage') return new VonageSmsProvider();
  if (name === 'http') return new GenericHttpSmsProvider();
  throw new Error('SMS_PROVIDER doit être twilio, vonage ou http.');
}
export function smsProviderConfigured(name: string) {
  if (name === 'twilio') return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  if (name === 'vonage') return Boolean(process.env.VONAGE_API_KEY && process.env.VONAGE_API_SECRET && process.env.VONAGE_STATUS_URL && process.env.VONAGE_WEBHOOK_SECRET);
  if (name === 'http') return Boolean(process.env.SMS_HTTP_URL && process.env.SMS_HTTP_STATUS_URL && process.env.SMS_HTTP_API_KEY && process.env.SMS_WEBHOOK_SECRET);
  return false;
}
