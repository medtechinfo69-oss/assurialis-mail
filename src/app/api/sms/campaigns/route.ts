import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireUser, unauthorized } from '@/lib/api';
import { smsSegments } from '@/lib/sms';
export const dynamic = 'force-dynamic';
export async function GET() {
 const user=await requireUser(); if(!user)return unauthorized();
 const campaigns=await prisma.smsCampaign.findMany({orderBy:{createdAt:'desc'},include:{_count:{select:{messages:true}},messages:{select:{status:true}}}}).catch(()=>[]);
 return NextResponse.json({campaigns:campaigns.map(c=>({...c,stats:c.messages.reduce<Record<string,number>>((a,m)=>{const key=m.status.toLowerCase();return {...a,[key]:(a[key]??0)+1};},{}),messages:undefined}))});
}
export async function POST(req:NextRequest) {
 const user=await requireUser(); if(!user)return unauthorized();
 const parsed=z.object({name:z.string().trim().min(1).max(160),message:z.string().trim().min(1).max(2000),senderId:z.string().regex(/^(?:\+[1-9]\d{7,14}|[A-Za-z0-9]{1,11})$/),listId:z.string().min(1),scheduledAt:z.string().datetime().optional()}).safeParse(await req.json().catch(()=>null));
 if(!parsed.success)return NextResponse.json({error:'Nom, texte, sender ID ou liste invalide.'},{status:422});
 try {
  const members=await prisma.contactListMember.findMany({where:{listId:parsed.data.listId},include:{contact:true}});
  const skipped:string[]=[]; const prepared:{contactId:string;phone:string;body:string}[]=[];
  for(const {contact} of members){
   if(!contact.consentAt||!contact.consentSource||!contact.consentTextVersion){skipped.push(`${contact.prenom} ${contact.nom} <${contact.email}>`.trim());continue;}
   const number=contact.phone?.trim()??'';
   if(!/^\+[1-9]\d{7,14}$/.test(number))continue;
   const suppressed=await prisma.suppressionEntry.findFirst({where:{channel:'SMS',address:number}}); if(suppressed)continue;
   const body=`${parsed.data.message.replaceAll('{prenom}',contact.prenom||'')}${/STOP SMS/i.test(parsed.data.message)?'':'\nSTOP SMS'}`;
   prepared.push({contactId:contact.id,phone:number,body});
  }
  if(skipped.length)return NextResponse.json({error:'Consentement incomplet : la campagne est bloquée. Ajoutez date, source et version du texte de consentement pour chaque contact.',consentMissing:skipped},{status:422});
  const campaign=await prisma.smsCampaign.create({data:{...parsed.data,scheduledAt:parsed.data.scheduledAt?new Date(parsed.data.scheduledAt):null,status:'SCHEDULED',totalCount:prepared.length}});
  const batch=prepared.map(row=>({...row,campaignId:campaign.id,provider:process.env.SMS_PROVIDER??'generic'}));
  if(batch.length)await prisma.smsMessage.createMany({data:batch,skipDuplicates:true});
  await prisma.activityLog.create({data:{actor:user.email,action:'sms.campaign.created',entity:'SmsCampaign',entityId:campaign.id,metadata:{queued:batch.length}}});
  return NextResponse.json({campaign,queued:batch.length,estimate:{...smsSegments(parsed.data.message+'\nSTOP SMS'),recipients:batch.length}},{status:201});
 } catch { return NextResponse.json({error:'Impossible de créer la campagne SMS. Vérifiez les migrations.'},{status:500}); }
}
