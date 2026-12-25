import assert from 'node:assert/strict';
import test from 'node:test';
import type { Speech } from '../src/adapter.ts';
import { rollingMemory } from '../src/rolling.ts';

function speech(atMs: number, text = '普通发言', revision = 1): Speech {
  return { type: 'speech', id: `${atMs}-${revision}`, atMs, segment: `s${atMs}`, revision, speaker: '甲', text };
}

test('Friday rolls by speech time, keeping only four older clues and four recent rows', () => {
  const memory = rollingMemory();
  const clues = ['谁来验收？', '决定分批发布', '存在延期风险', '我负责验证', '我不同意'].map((text, i) => speech(i, text));
  for (let i = 5000; i > 4; i--) memory.accept(speech(i));
  for (const i of [4, 1, 0, 3, 2]) memory.accept(clues[i]);
  assert.deepEqual(memory.read(), {
    recent: [4997, 4998, 4999, 5000].map(i => speech(i)), anchors: clues.slice(1),
  });
  memory.accept(speech(4999, '怎么验证？', 2));
  for (const i of [5001, 5002, 5003]) memory.accept(speech(i));
  assert.deepEqual(memory.read().anchors, [...clues.slice(2), speech(4999, '怎么验证？', 2)]);
});

test('Friday rechecks corrected clues, isolates snapshots and forgets on clear', () => {
  const memory = rollingMemory();
  const first = speech(1, '决定今天发布');
  memory.accept(first);
  first.text = '外部修改';
  for (const i of [3, 2, 5, 4]) memory.accept(speech(i));
  const snapshot = memory.read();
  assert.equal(snapshot.anchors[0].text, '决定今天发布');
  snapshot.anchors[0].text = '外部修改';
  snapshot.recent.pop();
  assert.equal(memory.read().anchors[0].text, '决定今天发布');
  assert.equal(memory.read().recent.length, 4);
  memory.accept(speech(1, '有风险', 2));
  memory.accept(speech(1, '旧版决定'));
  assert.deepEqual(memory.read().anchors, [speech(1, '有风险', 2)]);
  memory.accept(speech(1, '口误', 3));
  assert.deepEqual(memory.read().anchors, []);
  memory.accept(speech(1, '谁来验收？', 4));
  assert.deepEqual(memory.read().anchors, [speech(1, '谁来验收？', 4)]);
  memory.clear();
  assert.deepEqual(memory.read(), { recent: [], anchors: [] });
});
