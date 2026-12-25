// node scripts/stress-meeting.ts — three hours of virtual timestamps, not a real-time soak.
// In-memory discussion only: no audio, transport, model or saved transcript.
import assert from 'node:assert/strict';
import { discussion } from '../src/discussion.ts';

const seconds = 3 * 60 * 60, pause = seconds / 2 + 1, resume = pause + 60;
const keyword = (second: number) => `batch${second}end`;
const lines = ['谁来确认进度？', '我来整理清单。', '我不同意提前发布。', '测试仍在进行。'];
function speech(second: number, revision = 1) {
  const segment = `s${second}`;
  return { type: 'speech' as const, segment, id: `${segment}:${revision}`, revision,
    atMs: second * 1000, speaker: `P${second % 5}`,
    text: revision === 1 ? lines[second % lines.length] : `已核对 ${keyword(second)}。` };
}

const started = performance.now();
const meeting = discussion('Friday synthetic');
const queryMs: number[] = [];
let accepted = 0, revisions = 0, ignored = 0, second = 1;
async function checkQuery(target: number, through: number) {
  const before = performance.now();
  const reply = await meeting.query(keyword(target));
  queryMs.push(performance.now() - before);
  assert.ok(reply.kind === 'answer' && 'evidence' in reply && 'throughMs' in reply);
  assert.equal(reply.throughMs, through * 1000);
  assert.deepEqual(reply.evidence, [{ segment: `s${target}`, revision: 2, atMs: target * 1000 }]);
}

try {
  for (; second <= seconds; second++) {
    if (second === pause) meeting.boundary('pause', pause * 1000);
    if (second === resume) {
      meeting.boundary('resume', resume * 1000);
      // A late arrival inside the gap must still be excluded after resuming.
      assert.equal(meeting.accept({ ...speech(pause), id: 'late' }), undefined);
    }
    const row = meeting.accept(speech(second));
    if (second >= pause && second < resume) {
      assert.equal(row, undefined);
      ignored++;
      continue;
    }
    assert.ok(row);
    accepted++;
    if (second % 60 !== 0) continue;

    // Correct the first caption of the minute after another 59 have arrived.
    const correction = speech(second - 59, 2);
    assert.equal(meeting.accept(correction)?.revision, 2);
    revisions++;
    assert.equal(meeting.accept(correction), undefined);
    assert.equal(meeting.accept({ ...speech(second - 59), id: `stale${second}` }), undefined);
    await checkQuery(second - 59, second);
  }

  // The earliest correction must still be retrievable three virtual hours later.
  await checkQuery(1, seconds);
  const draft = meeting.queryLocal('/report');
  assert.ok('markdown' in draft && draft.markdown.includes('记录暂停'));
  const { report } = await meeting.finish();
  assert.equal(report.minutes.status, 'stopped');
  assert.deepEqual(report.minutes.gaps, [{ start: pause * 1000, end: resume * 1000 }]);
  assert.equal(report.count, seconds - (resume - pause));
  assert.equal(report.digest.count, accepted);
  assert.equal(report.digest.throughMs, seconds * 1000);
  const entries = report.minutes.sections[0].discussion;
  assert.equal(entries.length, accepted);
  entries.forEach(({ evidence, text }, index) => {
    const t = index + 1 + (index >= pause - 1 ? resume - pause : 0);
    const expected = speech(t, t % 60 === 1 ? 2 : 1);
    assert.equal(evidence.segment, expected.segment);
    assert.equal(evidence.revision, expected.revision);
    assert.equal(text, expected.text);
  });
  queryMs.sort((a, b) => a - b);
  console.log(JSON.stringify({ ok: true, virtualSeconds: seconds, realTime: false,
    accepted, revisions, pausedSkipped: ignored, queries: queryMs.length,
    queryP95Ms: Number(queryMs[Math.ceil(queryMs.length * 0.95) - 1].toFixed(2)),
    minuteEntries: entries.length, highlights: report.digest.highlights.length,
    reportBytes: Buffer.byteLength(draft.markdown), elapsedMs: Math.round(performance.now() - started) }));
} catch {
  // Assertion diffs may contain speech; emit only the failed checkpoint.
  console.error(JSON.stringify({ ok: false, virtualSecond: Math.min(second, seconds), accepted, revisions }));
  process.exitCode = 1;
}
