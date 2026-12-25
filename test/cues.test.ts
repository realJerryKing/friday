import assert from 'node:assert/strict';
import test from 'node:test';
import { cues } from '../src/cues.ts';
import { replay } from '../src/meeting.ts';

const speech = (text: string, atMs: number) => ({ type: 'speech', id: `e${atMs}`, segment: `s${atMs}`, atMs, speaker: '甲', revision: 1, text });
const view = (events: unknown[]) => replay({ title: '模拟', agenda: ['试点'], events }).shared;

test('local cues retain exact citations, allow multiple signals and prompt human review', () => {
  const proposal = '我 建议先试点，因为测试结果显示延迟过高。';
  const result = cues(view([proposal, '我们决定周一试点。', '我来整理清单。', '存在延期风险。'].map(speech)));
  assert.equal(result.source, 'local');
  assert.deepEqual(result.proposals, [{ text: proposal, speaker: '甲', evidence: { segment: 's0', revision: 1, atMs: 0 } }]);
  assert.deepEqual(result.reasons, result.proposals);
  assert.deepEqual(result.decisionStatements.map(q => q.text), ['我们决定周一试点。']);
  assert.deepEqual(result.commitmentStatements.map(q => q.text), ['我来整理清单。']);
  assert.deepEqual(result.risks.map(q => q.text), ['存在延期风险。']);
  assert.match(result.notice, /主持人复核.*不判定共识/);
  assert.match(result.prompts.join(''), /交付物与期限/);
  assert.equal(result.truncated, false);
});

test('questions, denials, tentative speech and commands do not affirm decisions or commitments', () => {
  const rows = ['我们还没决定', '我们决定了吗', '我们决定这么办是否合适', '我 来 跟进 吗。', '我负责可以吗？',
    '如果我来整理', '我可能负责', '我来提交吧', '不用我负责', '我来自上海', '我们不建议', '没有风险', '风险已经解除',
    '不是因为成本', '没有数据表明项目成功', '我负责哪部分', '我们决定什么时间出发', '不用担心', '决定权在项目组', '/stop'];
  const result = cues(view(rows.map(speech)));
  assert.deepEqual(result.prompts, []);
  assert.equal(cues(view([])).throughMs, 0);
});

test('only visible revisions survive; limits skip whole quotes and preserve speech order', () => {
  const result = cues(view([speech('我负责旧版', 1), { type: 'pause', atMs: 2, id: 'p' }, speech('我负责暂停内容', 3),
    { type: 'resume', atMs: 4, id: 'r' }, { ...speech('我负责新版', 1), id: 'fix', revision: 2 },
    ...Array.from({ length: 7 }, (_, i) => speech('我建议试点', 11 - i)),
    speech('我来' + '很'.repeat(600), 12), { ...speech('我来确认', 13), speaker: '乙'.repeat(129) },
    { ...speech('我来确认', 14), segment: 'x'.repeat(257) }]));
  assert.deepEqual(result.commitmentStatements, [{ text: '我负责新版', speaker: '甲', evidence: { segment: 's1', revision: 2, atMs: 1 } }]);
  assert.deepEqual(result.proposals.map(q => q.evidence.atMs), [7, 8, 9, 10, 11]);
  assert.equal(result.throughMs, 14);
  assert.equal(result.truncated, true);
});
