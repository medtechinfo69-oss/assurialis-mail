import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSmsProvider, isStop, verifySmsWebhook } from '@/lib/sms';
export const runtime='nodejs';
export async function POST(req:NextRequest){
 const raw=await req.text(); if(!verifySmsWebhook(raw,req.headers.get('x-sms-signature')))return NextResponse.json({error:'Invalid webhook signature.'},{status:401});
 let body:Record<string,unknown>;try{body=JSON.parse(raw) as Record<string,unknown>}catch{return NextResponse.json({error:'Invalid JSON.'},{status:400})}
 const parsed=createSmsProvider().parseWebhook(body);
 if(isStop(String(body.Body??body.text??''))){const phone=String(body.From??body.msisdn??body.phone??'');if(/^\+[1-9]\d{7,14}$/.test(phone))await prisma.suppressionEntry.upsert({where:{channel_address:{channel:'SMS',address:phone}},create:{channel:'SMS',address:phone,reason:'STOP',source:'sms-webhook'},update:{reason:'STOP'}});return NextResponse.json({ok:true,action:'suppressed'});}
 if(!parsed.id)return NextResponse.json({error:'Missing message identifier.'},{status:422});
 const message=await prisma.smsMessage.findFirst({where:{providerId:parsed.id}});if(!message)return NextResponse.json({ok:true,ignored:true});
 await prisma.smsMessage.update({where:{id:message.id},data:{status:parsed.status.toUpperCase() as 'QUEUED'|'SENT'|'DELIVERED'|'FAILED'|'UNDELIVERED',...(parsed.status==='delivered'?{deliveredAt:new Date()}: {})}});
 if(parsed.status==='undelivered'||parsed.status==='failed')await prisma.suppressionEntry.upsert({where:{channel_address:{channel:'SMS',address:message.phone}},create:{channel:'SMS',address:message.phone,reason:parsed.status,source:'sms-webhook'},update:{reason:parsed.status}});
 return NextResponse.json({ok:true});
}
