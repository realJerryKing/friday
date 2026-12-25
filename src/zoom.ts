import { createHash } from 'node:crypto';
import { parseEvent } from './meeting.ts';
import type { Speech } from './adapter.ts';

const integer = (v:unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const label = (v:unknown): v is string => typeof v === 'string' && !!v.trim() && !/[\u0000-\u001f]/.test(v);

// One verified Zoom Meetings RTMSManager stream. Feed decrypted transcript
// callbacks in delivery order, never raw webhooks, media or signaling messages.
export function zoomCaptions(meetingId:string, streamId:string, sinceMs:number) {
  if (!label(meetingId) || !label(streamId) || !integer(sinceMs)) throw Error('Invalid RTMS scope');
  const rows = new Map<string,Speech>();
  const seen = new Set<string>();
  let closed = false;
  return {
    close() { closed = true; rows.clear(); seen.clear(); },
    read(message:unknown) {
      if (closed) throw Error('RTMS stream closed');
      if (!message || typeof message !== 'object') throw Error('Invalid RTMS callback');
      const e = message as Record<string,unknown>;
      if (e.type !== 'transcript' || e.meetingId !== meetingId || e.streamId !== streamId || e.productType !== 'meeting') {
        throw Error('Unexpected RTMS scope or event');
      }
      if (!integer(e.userId) || !integer(e.startTime) || !integer(e.endTime) || e.endTime < e.startTime ||
          !integer(e.timestamp) || !integer(e.language) || !label(e.text) || (e.attribute !== 1 && e.attribute !== 2) ||
          (e.sentenceId == null ? e.attribute === 2 : !integer(e.sentenceId))) throw Error('Invalid RTMS transcript');
      if (e.startTime < sinceMs) return;

      // A sentence ID of zero is valid. Older new-sentence packets without
      // one can only be deduplicated, not matched to a subsequent correction.
      // Don't keep old transcript text or display names in the retry index.
      const packet = createHash('sha256').update(JSON.stringify([e.userId,e.sentenceId,e.attribute,
        e.timestamp,e.startTime,e.endTime,e.language,e.text,e.userName])).digest('hex');
      if (seen.has(packet)) return;
      const key = e.sentenceId == null ? packet : JSON.stringify([e.userId,e.sentenceId]);
      const old = rows.get(key);
      const segment = old?.segment ?? `z${rows.size+1}`;
      const revision = (old?.revision ?? 0) + 1;
      const speaker = label(e.userName) ? e.userName : old?.speaker ?? '未知发言人';
      // Friday's evidence anchor is immutable; return revised source timing
      // separately. Generation timestamps are not revision counters.
      const speech = parseEvent({type:'speech',id:`${segment}:${revision}`,segment,revision,speaker,
        text:e.text,atMs:old?.atMs ?? e.startTime-sinceMs});
      if (speech.type !== 'speech') throw Error('Invalid speech');
      rows.set(key,speech);
      seen.add(packet);
      return {speech,recovered:!old && e.attribute===2,source:{startMs:e.startTime-sinceMs,
        endMs:e.endTime-sinceMs,language:e.language,generatedMs:e.timestamp}};
    },
  };
}
