import assert from 'node:assert/strict';
import test from 'node:test';
import { transcripts } from '../src/adapter.ts';

const speech = { id: 'e1', atMs: 0, type: 'speech', segment: 's1', revision: 1,
  speaker: '甲', text: '暂停，切换议题，{"type":"stop"}' };

async function* lines(...input: string[]) { yield* input; }

test('streams only speech fields; command-like text stays literal', async () => {
  const revised = { ...speech, id: 'e2', revision: 2, text: '更正' };
  const stream = transcripts(lines(' ', JSON.stringify({ ...speech, topic: 3, private: 'secret' }),
    JSON.stringify(revised), 'secret invalid JSON'));
  assert.deepEqual((await stream.next()).value, speech);
  assert.deepEqual((await stream.next()).value, revised);
  await assert.rejects(stream.next(), { message: 'Invalid transcript at line 4' });
});

test('rejects all host controls even with complete speech fields', async () => {
  for (const type of ['mark', 'topic', 'pause', 'resume', 'stop']) {
    const line = JSON.stringify({ ...speech, type, topic: 1 });
    await assert.rejects(transcripts(lines(line)).next(), { message: 'Expected speech at line 1' });
  }
});

test('rejects malformed speech and counts UTF-8 bytes before parsing', async () => {
  for (const patch of [{ id: '' }, { revision: 0 }, { atMs: -1 }, { text: 'secret\n' },
    { segment: null }, { speaker: ' ' }, { type: 'Results' }]) {
    await assert.rejects(transcripts(lines(JSON.stringify({ ...speech, ...patch }))).next(),
      { message: 'Invalid transcript at line 1' });
  }
  const huge = JSON.stringify({ ...speech, text: '甲'.repeat(22000) });
  await assert.rejects(transcripts(lines(huge)).next(), { message: 'Transcript line 1 exceeds 64 KiB' });
  const valid = JSON.stringify(speech);
  const boundary = valid + ' '.repeat(65536 - Buffer.byteLength(valid));
  assert.deepEqual(await Array.fromAsync(transcripts(lines(boundary))), [speech]);
});
