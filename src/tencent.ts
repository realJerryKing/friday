import { parseEvent } from './meeting.ts';
import type { Speech } from './adapter.ts';

const record = (v:unknown): v is Record<string,unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const label = (s:unknown): s is string => typeof s === 'string' && !!s.trim() && !/[\u0000-\u001f]/.test(s);

// Input contract only, not a webhook endpoint. The caller must verify, decrypt,
// scope and order deliveries before invoking this one-meeting decoder.
export function tencentCaptions(meetingId:string, sinceMs:number) {
  if (!label(meetingId) || !Number.isSafeInteger(sinceMs) || sinceMs < 0) throw Error('Invalid session');
  const seen = new Set<string>();
  const latest = new Map<string,Speech>();
  return (message:unknown): Speech[] => {
    if (!record(message) || message.event !== 'meeting.asr-push' || !label(message.trace_id) ||
        !Array.isArray(message.payload) || !message.payload.length) throw Error('Invalid push');
    if (seen.has(message.trace_id)) return [];
    const batch = new Map<string,Speech>();
    for (const part of message.payload) {
      if (!record(part) || !record(part.meeting_info) || part.meeting_info.meeting_id !== meetingId ||
          !Array.isArray(part.asr_content)) throw Error('Unexpected meeting or payload');
      for (const item of part.asr_content) {
        if (!record(item) || !label(item.sid) || !record(item.content)) throw Error('Invalid sentence');
        const time = typeof item.speech_time === 'string' && /^\d+$/.test(item.speech_time) ? Number(item.speech_time) : item.speech_time;
        if (typeof time !== 'number' || !Number.isSafeInteger(time) || time < 0) throw Error('Invalid speech time');
        if (time < sinceMs) continue;
        const segment = item.sid;
        const old = latest.get(segment);
        const speaker = record(item.speaker) && label(item.speaker.nickname) ? item.speaker.nickname : '未知发言人';
        const speech = parseEvent({type:'speech',id:JSON.stringify([message.trace_id,segment]),segment,
          speaker,text:item.content.text,atMs:time-sinceMs,revision:(old?.revision ?? 0)+1});
        if (speech.type !== 'speech' || batch.has(segment) || (old && old.atMs !== speech.atMs)) throw Error('Ambiguous sentence');
        batch.set(segment,speech);
      }
    }
    // Validate the full delivery before marking its trace or applying any updates.
    seen.add(message.trace_id);
    const changes:Speech[] = [];
    for (const [key,speech] of batch) {
      const old = latest.get(key);
      if (old?.text === speech.text && old.speaker === speech.speaker) continue;
      latest.set(key,speech);
      changes.push(speech);
    }
    return changes;
  };
}
