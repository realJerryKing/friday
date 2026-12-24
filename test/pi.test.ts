import assert from 'node:assert/strict';
import test from 'node:test';
import { createPiModel } from '../src/pi.ts';

const key = () => 'synthetic';
const signal = new AbortController().signal;

test('固定 OpenAI 模型，只发送提示文本，不提供工具', async () => {
  const run = createPiModel(async (model, context, options) => {
    assert.equal(model.provider, 'openai');
    assert.equal(model.id, 'gpt-4.1-mini');
    assert.equal(context.tools, undefined);
    assert.deepEqual(context.messages.map(m => [m.role, m.content]), [['user', '合成问题']]);
    assert.deepEqual(options, { apiKey: key(), signal, maxTokens: 80, maxRetries: 0 });
    return { stopReason: 'stop', content: [
      { type: 'thinking', thinking: '内部' }, { type: 'text', text: '答' }, { type: 'text', text: '案' },
    ] };
  }, key);
  assert.equal(await run('合成问题', 80, signal), '答案');
});

test('缺少密钥或提前取消时不发请求', async () => {
  let calls = 0;
  const run = createPiModel(async () => { calls++; throw new Error(); }, () => undefined);
  await assert.rejects(run('', 80, signal), /OPENAI_API_KEY/);
  await assert.rejects(run('', 80, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls, 0);
});

test('取消后丢弃返回内容，服务端取消也报告 AbortError', async () => {
  const controller = new AbortController();
  const run = createPiModel(async () => {
    controller.abort();
    return { stopReason: 'stop', content: [{ type: 'text', text: '迟到' }] };
  }, key);
  await assert.rejects(run('', 80, controller.signal), { name: 'AbortError' });
  const aborted = createPiModel(async () => ({ stopReason: 'aborted', content: [] }), key);
  await assert.rejects(aborted('', 80, signal), { name: 'AbortError' });
});

test('隐藏 API 错误详情，拒绝不完整、工具或空响应', async () => {
  const fail = createPiModel(async () => { throw new Error('synthetic'); }, key);
  await assert.rejects(fail('', 80, signal), { message: 'OpenAI 请求失败' });
  for (const stopReason of ['error', 'length', 'toolUse'] as const) {
    const run = createPiModel(async () => ({ stopReason, content: [{ type: 'text', text: '部分' }] }), key);
    await assert.rejects(run('', 80, signal), /请求失败|长度限制/);
  }
  const empty = createPiModel(async () => ({ stopReason: 'stop', content: [] }), key);
  await assert.rejects(empty('', 80, signal), /未返回文本/);
});
