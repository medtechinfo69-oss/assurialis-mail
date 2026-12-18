import { NextRequest,NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSmsProvider, getConfiguredSmsProvider, isPermanentSmsSendError } from '@/lib/sms';
export const runtime='nodejs';export const maxDuration=60;
function resolveTemplateVariables(value:unknown,firstName:string){if(!value||typeof value!=='object'||Array.isArray(value))return undefined;return Object.fromEntries(Object.entries(value as Record<string,unknown>).map(([key,raw])=>[key,String(raw??'').replace(/\{\{?prenom\}?\}/gi,firstName)]));}
export async function GET(req:NextRequest){
 const auth=req.headers.get('authorization');if(!process.env.CRON_SECRET||auth!==`Bearer ${process.env.CRON_SECRET}`)return NextResponse.json({error:'Unauthorized'},{status:401});
 const staleBefore=new Date(Date.now()-15*60*1000);await prisma.smsMessage.updateMany({where:{status:'PROCESSING',updatedAt:{lt:staleBefore}},data:{status:'FAILED',lastError:'Send outcome unknown after worker timeout; check provider before retrying.'}});
 const due=await prisma.smsCampaign.findMany({where:{status:{in:['SCHEDULED','SENDING']},OR:[{scheduledAt:null},{scheduledAt:{lte:new Date()}}]},select:{id:true,senderId:true,contentSid:true,contentVariables:true},take:10});
 const configured=await getConfiguredSmsProvider();const provider=createSmsProvider(configured.kind,configured.credentials);let sent=0,failed=0;
 for(const campaign of due){await prisma.smsCampaign.updateMany({where:{id:campaign.id,status:{in:['SCHEDULED','SENDING']}},data:{status:'SENDING'}});
  const rows=await prisma.smsMessage.findMany({where:{campaignId:campaign.id,status:'QUEUED',attempts:{lt:4}},take:20,orderBy:{createdAt:'asc'}});
  for(const row of rows){const lock=await prisma.smsMessage.updateMany({where:{id:row.id,status:'QUEUED',attempts:row.attempts},data:{status:'PROCESSING',attempts:{increment:1}}});if(!lock.count)continue;
   try{const consent=await prisma.contact.findUnique({where:{id:row.contactId},select:{consentAt:true,consentSource:true,consentTextVersion:true,prenom:true}});if(!consent?.consentAt||!consent.consentSource||!consent.consentTextVersion){await prisma.smsMessage.update({where:{id:row.id},data:{status:'SUPPRESSED',lastError:'Consent evidence missing at send time'}});continue;}if(await prisma.suppressionEntry.findFirst({where:{channel:'SMS',address:row.phone}})){await prisma.smsMessage.update({where:{id:row.id},data:{status:'UNDELIVERED',lastError:'Suppressed'}});continue;}const result=await provider.send(row.phone,row.body,campaign.senderId,campaign.contentSid?{contentSid:campaign.contentSid,contentVariables:resolveTemplateVariables(campaign.contentVariables,consent.prenom)}:undefined);await prisma.smsMessage.update({where:{id:row.id},data:{status:'SENT',provider:configured.kind,providerId:result.id,sentAt:new Date()}});await prisma.smsCampaign.update({where:{id:campaign.id},data:{sentCount:{increment:1}}});await prisma.activityLog.create({data:{actor:'sms-queue',action:'sms.sent',entity:'SmsMessage',entityId:row.id,metadata:{provider:configured.kind}}});sent++;
   }catch(e){const attempts=row.attempts+1;const permanent=isPermanentSmsSendError(e);const messageError=e instanceof Error?e.message.slice(0,480):'Provider error';await prisma.smsMessage.update({where:{id:row.id},data:{status:permanent||attempts>=4?'FAILED':'QUEUED',lastError:messageError}});if(permanent||attempts>=4)await prisma.smsCampaign.update({where:{id:campaign.id},data:{failedCount:{increment:1}}});failed++;}
  }
  const pending=await prisma.smsMessage.count({where:{campaignId:campaign.id,status:{in:['QUEUED','PROCESSING']}}});if(!pending)await prisma.smsCampaign.update({where:{id:campaign.id},data:{status:'COMPLETED'}});
 }
 return NextResponse.json({campaigns:due.length,sent,failed});
}
