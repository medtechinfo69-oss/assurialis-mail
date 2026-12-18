import { NextRequest, NextResponse } from 'next/server';
import { hasCronAuthorization } from '@/lib/cron-auth';
import { dispatchSmsCampaigns } from '@/lib/sms/worker';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
export async function GET(request: NextRequest) {
  if (!hasCronAuthorization(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try { return NextResponse.json(await dispatchSmsCampaigns()); }
  catch (error) { console.error('SMS dispatcher failed:', error); return NextResponse.json({ error: 'SMS queue could not be processed.' }, { status: 500 }); }
}
