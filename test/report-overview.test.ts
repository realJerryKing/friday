import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../src/meeting.ts';
import { renderReport } from '../src/report.ts';

const speech = (atMs: number, text: string, revision = 1) => ({
  type: 'speech', id: `e${atMs}-${revision}`, segment: `s${atMs}`, atMs, revision, speaker: '甲', text,
});
function overview(events: unknown[]) {
  const { shared } = replay({ title: '模拟', agenda: ['测试'], events });
  return renderReport(shared, []).split('## 复核概览')[1].split('## 记录缺口')[0];
}

test('overview uses visible speech times and only the listed, current clues', () => {
  const result = overview([
    speech(61002, '我来跟进。'), speech(1, '我反对。'), speech(1, '普通发言', 2),
    ...Array.from({ length: 7 }, (_, i) => speech(i + 2, `第${i}项呢？`)),
    { type: 'mark', id: 'private', segment: 's1', atMs: 62000 },
    { type: 'pause', id: 'p', atMs: 63000 }, speech(64000, '我不同意。'),
  ]);
  assert.match(result, /00:00\.001 – 01:01\.002/);
  assert.match(result, /讨论跟踪所列.*五条.*疑问 5 条、分歧线索 0 条、待办候选 1 条/);
  assert.doesNotMatch(result, /甲|普通发言|跟进|private|不同意|反对|已达成共识/);
});

test('no fabricated span for empty or single-timestamp meetings', () => {
  assert.match(overview([]), /暂无记录.*疑问 0 条、分歧线索 0 条、待办候选 0 条/s);
  assert.match(overview([speech(0, '我不同意。')]), /仅 00:00\.000。.*分歧线索 1 条/s);
});
