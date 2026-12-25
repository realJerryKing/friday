import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../src/meeting.ts';
import { track } from '../src/tracker.ts';

const row = (text: string, atMs: number) => ({ text, atMs, segment: `s${atMs}`, revision: 1, speaker: '甲' });

test('tracks quoted clues only from visible speech with current source references', () => {
  const speech = (text: string, atMs: number) => ({ ...row(text, atMs), type: 'speech', id: `e${atMs}` });
  const { shared } = replay({ title: '模拟', agenda: ['发布'], events: [
    speech('我负责发版。', 1), speech('我不同意直接发布。', 2),
    { type: 'pause', id: 'p', atMs: 3 }, speech('暂停时谁负责？', 4), { type: 'resume', id: 'r', atMs: 5 },
    { ...speech('测试报告谁来整理？', 1), revision: 2, id: 'correction' }, speech('我来整理测试报告。', 6),
  ] });
  const result = track(shared.rows);
  assert.deepEqual(result.openQuestions, [{ text: '测试报告谁来整理？', speaker: '甲', evidence: { segment: 's1', revision: 2, atMs: 1 } }]);
  assert.deepEqual(result.disagreementClues.map(c => c.text), ['我不同意直接发布。']);
  assert.deepEqual(result.actionCandidates.map(c => c.text), ['我来整理测试报告。']);
  assert.equal(result.throughMs, 6);
  assert.equal(result.truncated, false);
  assert.match(result.notice, /不代表决定或承诺/);
});

test('revisions demote stale clues, and tentative or negated speech is not a task or objection', () => {
  const rows = ['我来整理吗', '我可能会负责整理', '建议由甲负责', '不用我来跟进', '没有分歧', '我不反对',
    '我来自北京', '我会后有会议', '/stop'].map(row);
  const result = track([...rows, { ...row('天气不错。', 10), revision: 2 }, row('我反对。', 10)]);
  assert.deepEqual(result.disagreementClues, []);
  assert.deepEqual(result.actionCandidates, []);
  assert.deepEqual(result.openQuestions.map(c => c.text), ['我来整理吗']);
  assert.equal(track([]).throughMs, 0);
});

test('keeps only recent complete quotes in time order, without mutating input', () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(`第${i}版可以吗？`, 10-i));
  const result = track(Object.freeze([...rows, row('我负责' + '很'.repeat(600) + '吗？', 11),
    { ...row('谁来？', 12), segment: 'x'.repeat(500) }, { ...row('我反对', 13), speaker: '甲'.repeat(500) }]));
  assert.deepEqual(result.openQuestions.map(c => c.evidence.atMs), [6, 7, 8, 9, 10]);
  assert.equal(result.truncated, true);
  assert.equal(result.throughMs, 13);
  assert.doesNotMatch(JSON.stringify(result), /很{10}|甲{10}|x{10}/);
});
