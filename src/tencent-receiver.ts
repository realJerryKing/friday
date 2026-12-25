import type { EventEmitter } from 'node:events';
import { followReceiver, type ReceiverOptions } from './receiver.ts';

const record = (v:unknown): v is Record<string,unknown> => !!v && typeof v==='object' && !Array.isArray(v);
const label = (v:unknown):v is string => typeof v==='string' && !!v.trim() && !/[\u0000-\u001f]/.test(v);

// The caller supplies verified, decrypted, ordered envelopes. Do not serialize
// the raw webhook: it can contain account IDs, creator details and translations.
function scoped(event:Record<string,unknown>, expected:string, meetingId:string) {
  if (event?.event!==expected || !label(event.trace_id) || !Array.isArray(event.payload) || !event.payload.length)
    throw Error('Invalid envelope');
  const parts = event.payload.map((part:unknown)=>{
    if (!record(part) || !record(part.meeting_info) || !label(part.meeting_info.meeting_id)) throw Error('Invalid scope');
    return {id:part.meeting_info.meeting_id,part};
  });
  if (!parts.some(p=>p.id===meetingId)) return;
  if (!parts.every(p=>p.id===meetingId)) throw Error('Mixed scope');
  return parts;
}

function sentence(value:unknown) {
  if (!record(value) || !record(value.content) || typeof value.content.text!=='string' || !label(value.sid) ||
      (typeof value.speech_time!=='number' && typeof value.speech_time!=='string')) throw Error('Invalid sentence');
  const nickname = record(value.speaker) ? value.speaker.nickname : undefined;
  return {sid:value.sid,speech_time:value.speech_time,content:{text:value.content.text},
    speaker:label(nickname) ? {nickname} : undefined};
}

export function followTencent(receiver:EventEmitter, options:ReceiverOptions & {meetingId:string}) {
  const {meetingId} = options;
  return followReceiver(receiver,{provider:'tencent',meetingId},options,({send,finish,sinceMs})=>({
    'meeting.asr-push'(event) {
      const parts = scoped(event,'meeting.asr-push',meetingId);
      if (!parts) return;
      const payload = parts.map(({part})=>{
        if (!Array.isArray(part.asr_content)) throw Error('Invalid delivery');
        return {meeting_info:{meeting_id:meetingId},asr_content:part.asr_content.map(sentence)};
      });
      send({event:'meeting.asr-push',trace_id:event.trace_id,payload});
    },
    'meeting.end'(event) {
      const parts = scoped(event,'meeting.end',meetingId);
      if (!parts) return;
      let current = false;
      for (const {part} of parts) {
        const {operate_time:time,meeting_end_type:type} = part;
        if (typeof time!=='number' || !Number.isSafeInteger(time) || time<0 ||
            typeof type!=='number' || ![0,1,2,3].includes(type)) return finish('invalid');
        if (time>=sinceMs) current = true;
      }
      if (current) finish('stopped');
    },
    close() { finish('interrupted'); },
  }));
}
