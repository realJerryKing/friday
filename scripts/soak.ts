// node --expose-gc scripts/soak.ts — accelerated timestamps, not a real-time audio soak.
// Only synthetic in-memory discussions; no device, transport, model or transcript output.
import assert from 'node:assert/strict';
import { createHistogram } from 'node:perf_hooks';
import { setImmediate } from 'node:timers/promises';
import { discussion } from '../src/discussion.ts';

const sessions = 6, seconds = 4 * 3600, pauseAt = 1800, pauseSeconds = 120;
const lines = ['谁来确认进度？', '我来整理清单。', '风险仍在。', '测试进行中。'];
const started = performance.now();
const local = createHistogram(), asyncOffline = createHistogram(), finish = createHistogram();
const firstHour = createHistogram(), lastHour = createHistogram();
const ms = (n: number) => Number((n / 1e6).toFixed(4));
const stats = (h: ReturnType<typeof createHistogram>) => ({ count: h.count,
  p50: ms(h.percentile(50)), p95: ms(h.percentile(95)), p99: ms(h.percentile(99)), max: ms(h.max) });
const mib = (n: number) => Number((n / 2 ** 20).toFixed(2));
let peakHeap = 0, peakRss = 0;
function sample() {
  const { heapUsed, rss } = process.memoryUsage();
  peakHeap = Math.max(peakHeap, heapUsed);
  peakRss = Math.max(peakRss, rss);
  return mib(heapUsed);
}

let session = 1, second = 0, accepted = 0, skipped = 0, gaps = 0, maxRefs = 0;
let stage = 'require --expose-gc';
async function run() {
  stage = 'discussion';
  const meeting = discussion(`Friday synthetic ${session}`);
  const expectedGaps: { start: number; end: number }[] = [];
  let since = 1, firstRow: WeakRef<object> | undefined;
  for (second = 1; second <= seconds; second++) {
    const offset = second % 3600, atMs = second * 1000;
    if (offset === pauseAt) {
      meeting.boundary('pause', atMs);
      expectedGaps.push({ start: atMs, end: atMs + pauseSeconds * 1000 });
    }
    if (offset === pauseAt + pauseSeconds) {
      meeting.boundary('resume', atMs);
      since = second;
      gaps++;
    }
    const segment = `m${session}s${second}`;
    const row = meeting.accept({ type: 'speech', segment, id: segment, revision: 1, atMs,
      speaker: `P${second % 5}`, text: `${second} ${lines[second % lines.length]}` });
    const paused = offset >= pauseAt && offset < pauseAt + pauseSeconds;
    if (paused) {
      assert.equal(row, undefined);
      skipped++;
    } else {
      assert.ok(row);
      firstRow ??= new WeakRef(row);
      accepted++;
    }

    const before = process.hrtime.bigint();
    const reply = meeting.queryLocal('/pulse');
    const latency = process.hrtime.bigint() - before || 1n;
    local.record(latency);
    if (second <= 3600) firstHour.record(latency);
    if (second > seconds - 3600) lastHour.record(latency);
    assert.ok(reply.kind === 'pulse' && 'evidence' in reply && 'throughMs' in reply);
    assert.equal(reply.throughMs, paused ? 0 : atMs);
    const refs = reply.evidence;
    maxRefs = Math.max(maxRefs, refs.length);
    assert.ok(refs.length <= 8 && refs.every(r => r.atMs >= since * 1000 && r.segment.startsWith(`m${session}s`)));
    assert.equal(refs.at(-1)?.segment, paused ? undefined : segment);
    if (second % 10 === 0) {
      const start = process.hrtime.bigint();
      const answer = await meeting.query('/pulse');
      asyncOffline.record(process.hrtime.bigint() - start || 1n);
      assert.ok(answer.kind === 'pulse' && 'evidence' in answer && answer.source === 'local');
      assert.deepEqual(answer.evidence, refs);
    }
    if (second % 300 === 0) sample();
  }
  stage = 'finish';
  const start = process.hrtime.bigint();
  const { report } = await meeting.finish();
  finish.record(process.hrtime.bigint() - start || 1n);
  sample();
  assert.equal(report.count, seconds - expectedGaps.length * pauseSeconds);
  assert.deepEqual(report.minutes.gaps, expectedGaps);
  const closed = meeting.queryLocal('/pulse');
  assert.ok('evidence' in closed && closed.evidence.length === 0);
  assert.ok(firstRow);
  return [new WeakRef(meeting), firstRow];
}

const postGcHeapMiB: number[] = [];
try {
  assert.ok(globalThis.gc, 'Run with --expose-gc');
  globalThis.gc();
  const baselineHeapMiB = sample();
  for (; session <= sessions; session++) {
    const refs = await run();
    stage = 'release';
    // End the current JS job before collection: WeakRef keeps its target alive until then.
    await setImmediate();
    globalThis.gc();
    assert.ok(refs.every(ref => ref.deref() === undefined), 'Retained discussion or speech');
    postGcHeapMiB.push(sample());
  }
  stage = 'summary';
  assert.equal(maxRefs, 8);
  console.log(JSON.stringify({ ok: true, realTime: false, sessions, virtualSecondsPerSession: seconds,
    accepted, skipped, gaps, maxRefs, released: postGcHeapMiB.length, baselineHeapMiB, postGcHeapMiB,
    sampledPeakHeapMiB: mib(peakHeap), sampledPeakRssMiB: mib(peakRss),
    latencyMs: { pulseLocal: stats(local), pulseAsyncOffline: stats(asyncOffline), finish: stats(finish),
      localFirstHourP95: ms(firstHour.percentile(95)), localLastHourP95: ms(lastHour.percentile(95)) },
    elapsedMs: Math.round(performance.now() - started) }));
} catch {
  console.error(JSON.stringify({ ok: false, stage, session, second, accepted, postGcHeapMiB }));
  process.exitCode = 1;
}
