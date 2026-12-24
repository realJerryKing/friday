import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../src/meeting.ts';
import { brief } from '../src/runtime.ts';

const speech = { type: 'speech', speaker: '甲', revision: 1 };
const view = replay({ title: '不发送标题', agenda: ['其他', '进度'], events: [
  { ...speech, id: 'a', atMs: 1, segment: 's1', text: '无关内容' },
  { type: 'topic', id: 'b', atMs: 2, topic: 2 },
  { ...speech, id: 'c', atMs: 3, segment: 's2', text: '旧版' },
  { ...speech, id: 'd', atMs: 3, segment: 's2', revision: 2, text: '测试通过才发布' },
] }).shared;

test('extracts current evidence and sends only relevant fields to the model', async () => {
  assert.equal((await brief(view)).text, '〔s2 v2〕甲：测试通过才发布');
  const result = await brief(view, { budget: 400, model: async (prompt, limit) => {
    assert.match(prompt, /测试通过才发布/);
    assert.doesNotMatch(prompt, /无关内容|旧版|甲|标题/);
    assert.ok(limit > 0 && limit + Buffer.byteLength(prompt) <= 400);
    return '有条件发布〔s2 v2〕';
  } });
  assert.equal(result.source, 'model');
});

test('skips unavailable work and never exposes provider errors', async () => {
  let calls = 0;
  const model = async () => { calls++; throw Error('secret'); };
  assert.equal((await brief(view, { model, budget: 1 })).reason, 'budget');
  assert.equal((await brief(view, { model, signal: AbortSignal.abort() })).reason, 'cancelled');
  assert.equal((await brief({ ...view, rows: [] }, { model })).reason, 'empty');
  assert.equal(calls, 0);
  assert.deepEqual(await brief(view, { model }), { ...await brief(view), reason: 'model-error' });
});

test('cancellation and deadline return locally even if the provider ignores abort', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const reason of ['cancelled', 'timeout']) {
    const controller = new AbortController();
    let provider: AbortSignal | undefined;
    const pending = brief(view, { signal: controller.signal, model: (_, __, signal) => {
      provider = signal;
      return new Promise<string>(() => {});
    } });
    if (reason === 'cancelled') controller.abort();
    else t.mock.timers.tick(8000);
    assert.deepEqual(await pending, { ...await brief(view), reason });
    assert.ok(provider?.aborted);
  }
});
