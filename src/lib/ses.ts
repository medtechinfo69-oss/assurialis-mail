import {
  CreateEmailIdentityCommand,
  GetEmailIdentityCommand,
  SESv2Client,
  SendEmailCommand,
} from '@aws-sdk/client-sesv2';

export type SesIdentityState = {
  configured: boolean;
  tokens: string[];
  verificationStatus: string;
  dkimStatus: string;
  verifiedForSending: boolean;
};

export function sesConfigured() {
  return Boolean(process.env.SES_ACCESS_KEY && process.env.SES_SECRET_KEY);
}

function client() {
  if (!sesConfigured()) return null;
  return new SESv2Client({
    region: process.env.SES_REGION || 'eu-west-1',
    credentials: { accessKeyId: process.env.SES_ACCESS_KEY!, secretAccessKey: process.env.SES_SECRET_KEY! },
  });
}

export async function ensureSesIdentity(domain: string): Promise<SesIdentityState> {
  const ses = client();
  if (!ses) return { configured: false, tokens: [], verificationStatus: 'NOT_CONFIGURED', dkimStatus: 'NOT_CONFIGURED', verifiedForSending: false };
  let response;
  try {
    response = await ses.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
  } catch (error) {
    if ((error as { name?: string }).name !== 'NotFoundException') throw error;
    await ses.send(new CreateEmailIdentityCommand({ EmailIdentity: domain }));
    response = await ses.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
  }
  return {
    configured: true,
    tokens: response.DkimAttributes?.Tokens ?? [],
    verificationStatus: response.VerificationStatus ?? 'NOT_STARTED',
    dkimStatus: response.DkimAttributes?.Status ?? 'NOT_STARTED',
    verifiedForSending: response.VerifiedForSendingStatus ?? false,
  };
}

export async function getSesIdentity(domain: string): Promise<SesIdentityState> {
  const ses = client();
  if (!ses) return { configured: false, tokens: [], verificationStatus: 'NOT_CONFIGURED', dkimStatus: 'NOT_CONFIGURED', verifiedForSending: false };
  try {
    const response = await ses.send(new GetEmailIdentityCommand({ EmailIdentity: domain }));
    return {
      configured: true,
      tokens: response.DkimAttributes?.Tokens ?? [],
      verificationStatus: response.VerificationStatus ?? 'NOT_STARTED',
      dkimStatus: response.DkimAttributes?.Status ?? 'NOT_STARTED',
      verifiedForSending: response.VerifiedForSendingStatus ?? false,
    };
  } catch (error) {
    if ((error as { name?: string }).name === 'NotFoundException') {
      return { configured: true, tokens: [], verificationStatus: 'NOT_STARTED', dkimStatus: 'NOT_STARTED', verifiedForSending: false };
    }
    throw error;
  }
}

export async function sendSesEmail({ from, to, subject, text, html }: { from: string; to: string; subject: string; text: string; html: string }) {
  const ses = client();
  if (!ses) throw new Error('Configurez SES_ACCESS_KEY et SES_SECRET_KEY, ou choisissez SMTP.');
  await ses.send(new SendEmailCommand({
    FromEmailAddress: from,
    Destination: { ToAddresses: [to] },
    Content: {
      Simple: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: { Text: { Data: text, Charset: 'UTF-8' }, Html: { Data: html, Charset: 'UTF-8' } },
      },
    },
    ConfigurationSetName: process.env.SES_CONFIGURATION_SET || undefined,
  }));
}
