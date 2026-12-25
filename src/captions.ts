import type { LiveSpeech, MeetingEvents } from './feishu.ts';

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const label = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && !/[\u0000-\u001f]/.test(value);

function timestamp(value: unknown, scale = 1) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || n < 0 || !Number.isSafeInteger(n) || !Number.isSafeInteger(n * scale)) throw new Error('Invalid transcript timestamp');
  return n * scale;
}

function captions(raw: unknown, meetingId: string) {
  if (!object(raw) || (raw.event_type !== 'transcript_received' && raw.event_type !== 'meeting.activity')) return [];
  let payload = raw.payload;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { throw new Error('Invalid meeting activity JSON'); }
  }
  if (!object(payload)) throw new Error('Invalid meeting activity payload');
  if (raw.event_type === 'meeting.activity' && payload.activity_event_type !== 'transcript_received') return [];
  if (object(payload.meeting) && payload.meeting.id !== undefined && payload.meeting.id !== meetingId) {
    throw new Error('Transcript meeting ID mismatch');
  }
  const eventId = raw.event_id;
  if (!label(eventId) || !Array.isArray(payload.transcript_received_items)) throw new Error('Invalid transcript event');
  const time = typeof raw.event_time === 'string' ? Date.parse(raw.event_time) : NaN;
  return payload.transcript_received_items.map((item: unknown) => {
    if (!object(item) || !label(item.sentence_id) || !label(item.text)) throw new Error('Invalid transcript item');
    const name = object(item.speaker) ? item.speaker.user_name : undefined;
    return { eventId, time, segment: item.sentence_id, start: timestamp(item.start_time_ms),
      speaker: label(name) ? name : '未知发言人', text: item.text };
  });
}

export function createCaptions() {
  const seen = new Set<string>();
  const latest = new Map<string, { speech: LiveSpeech; time: number }>();
  let origin: number | undefined, meetingId: string | undefined;
  return (page: MeetingEvents): LiveSpeech[] => {
    const { id, start_time } = page.meeting;
    if (!label(id) || (meetingId !== undefined && meetingId !== id)) throw new Error('Invalid transcript meeting ID');
    // Validate the whole page before recording any deliveries, so a retry cannot lose rows.
    const items = page.events.flatMap(raw => captions(raw, id));
    origin ??= start_time == null ? items[0]?.start : timestamp(start_time, 1000);
    meetingId = id;
    const result: LiveSpeech[] = [];
    for (const { eventId, time, segment, start, speaker, text } of items) {
      const key = JSON.stringify([eventId, segment]);
      if (seen.has(key)) continue;
      seen.add(key);
      const previous = latest.get(segment);
      if (previous && time < previous.time) continue;
      const old = previous?.speech;
      const watermark = Number.isFinite(time) ? time : previous?.time ?? -Infinity;
      if (old && old.text === text && old.speaker === speaker) {
        latest.set(segment, { speech: old, time: watermark });
        continue;
      }
      const revision = (old?.revision ?? 0) + 1;
      const speech: LiveSpeech = { type: 'speech', id: `friday:${key}:${revision}`, segment, revision,
        atMs: old?.atMs ?? Math.max(0, start - origin!), speaker, text };
      latest.set(segment, { speech, time: watermark });
      result.push(speech);
    }
    return result;
  };
}
