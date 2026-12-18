import {describe,it,expect} from 'vitest';
import {isStop,smsSegments,createSmsProvider,verifySmsWebhook} from '@/lib/sms';
import {createHmac} from 'node:crypto';
describe('SMS safety helpers',()=>{
 it('counts GSM and Unicode segments',()=>{expect(smsSegments('a'.repeat(161)).segments).toBe(2);expect(smsSegments('🙂'.repeat(71)).segments).toBe(2);});
 it('recognizes STOP variants only as a standalone command',()=>{expect(isStop('STOP')).toBe(true);expect(isStop(' stop sms ')).toBe(true);expect(isStop('Please STOP')).toBe(false);});
 it('parses provider webhook statuses',()=>{const p=createSmsProvider('twilio');expect(p.parseWebhook({MessageSid:'SM1',MessageStatus:'delivered'})).toEqual({id:'SM1',status:'delivered',phone:''});expect(p.parseWebhook({status:'temporary-failure'}).status).toBe('failed');});
 it('requires valid HMAC signature',()=>{const raw='{}',signature=createHmac('sha256','secret').update(raw).digest('hex');expect(verifySmsWebhook(raw,signature,'secret')).toBe(true);expect(verifySmsWebhook(raw,'bad','secret')).toBe(false);});
});
