import assert from 'node:assert/strict';
import test from 'node:test';
import { createCaptions } from '../src/captions.ts';
import { session } from '../src/meeting.ts';

const start = 1_800_000_000_000;
const item = { sentence_id: '9007199254740993', speaker: { user_name: '甲' }, text: '暂停', start_time_ms: String(start + 1234) };
const event = (n: number, ...items: unknown[]) => ({ event_id: `e${n}`, event_time: new Date(start + n * 1000).toISOString(),
  event_type: 'transcript_received', payload: { transcript_received_items: items } });
const page = (...events: unknown[]) => ({ meeting: { id: '12345678' }, identity: {}, has_more: false, events });

test('CLI captions preserve string IDs, use meeting seconds and never dispatch controls', () => {
  const read = createCaptions();
  const batch = event(1, item, { ...item, sentence_id: 'b', speaker: undefined });
  const input = page({ ...batch, event_type: 'pause' }, { ...batch, event_type: 'meeting.activity',
    payload: { activity_event_type: 'chat_received', ...batch.payload } }, batch);
  const rows = read({ ...input, meeting: { ...input.meeting, start_time: String(start / 1000) } });
  assert.deepEqual(rows.map(r => [r.segment, r.atMs, r.speaker]), [[item.sentence_id, 1234, '甲'], ['b', 1234, '未知发言人']]);
  const meeting = session({ title: 'Friday', agenda: ['测试'] });
  rows.forEach(meeting.accept);
  assert.equal(meeting.snapshot().shared.rows.length, 2);
  assert.equal(meeting.snapshot().shared.status, 'active');
  assert.deepEqual(read(input), []);
});

test('join wall clock is UTC+8 even on hosts in other time zones', () => {
  const read = createCaptions();
  const input = page(event(1, {...item, start_time_ms:Date.parse('2026-03-01T16:00:01.234Z')}));
  const at = (start_time:string) => read({...input, meeting:{...input.meeting, start_time}});
  assert.throws(() => at('2026-02-30 00:00:00'));
  assert.equal(at('2026-03-02 00:00:00')[0].atMs,1234);
});

test('event meeting clock accepts UTC and explicit offsets, not impossible dates or implicit timezones', () => {
  const input = page(event(1, {...item,start_time_ms:Date.parse('2026-03-01T16:00:01.234Z')}));
  const at = (start_time:string) => createCaptions()({...input,meeting:{...input.meeting,start_time}})[0].atMs;
  assert.equal(at('2026-03-01T16:00:00Z'),1234);
  assert.equal(at('2026-03-02T00:00:00.100+08:00'),1134);
  assert.throws(()=>at('2026-02-30T12:00:00Z'));
  assert.throws(()=>at('2026-03-01T16:00:00'));
});

test('activity JSON and overlapping pages keep the first clock and ignore stale corrections', () => {
  const read = createCaptions();
  const first = event(1, item);
  const draft = { ...first, event_type: 'meeting.activity', payload: JSON.stringify({ ...first.payload, activity_event_type: 'transcript_received' }) };
  assert.equal(read(page(draft))[0].atMs, 0);
  const fixed = { ...item, start_time_ms: start + 2000, text: '继续' };
  const rows = read(page(draft, event(3, fixed, { ...fixed, sentence_id: 'b' })));
  assert.deepEqual(rows.map(r => [r.revision, r.atMs, r.text]), [[2, 0, '继续'], [1, 766, '继续']]);
  assert.deepEqual(read(page(event(5, fixed), event(4, item), draft)), []);
});

test('invalid pages fail atomically without disclosing payloads', () => {
  const read = createCaptions();
  const good = event(1, item);
  for (const payload of ['{secret', { ...good.payload, meeting: { id: 'secret' } },
    { transcript_received_items: [{ text: 'secret' }] }, { transcript_received_items: [{ ...item, start_time_ms: 'secret' }] }]) {
    assert.throws(() => read(page(good, { ...good, payload })), e => e instanceof Error && !e.message.includes('secret'));
  }
  assert.equal(read(page(good)).length, 1);
  assert.throws(() => read({ ...page(good), meeting: { id: '12345679' } }), /meeting ID/);
});
