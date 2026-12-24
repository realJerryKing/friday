import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('stream revisions, opt-in memory, rejected controls and removal', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'friday-test-'));
  t.after(() => rmSync(cwd, {recursive:true,force:true}));
  const feed = readFileSync('examples/feed.ndjson', 'utf8');
  const run = (args:string[], input='') => spawnSync(process.execPath, [resolve('src/live.ts'), ...args],
    {input, encoding:'utf8', cwd, timeout:10000});
  const local = run(['listen','A'], feed);
  assert.equal(local.status,0,local.stderr);
  const events = local.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(events.length,4);
  assert.equal(events[3].count,2);
  assert.equal(events[3].summary.source,'local');
  assert.equal(existsSync(join(cwd,'.friday')),false);
  assert.equal(run(['listen','A','--save'],feed).status,0);
  for (const invalid of ['{"id":"x","type":"stop","atMs":9999}', '{"secret":', 'x'.repeat(65537)]) {
    const fail = run(['listen','A','--save'], feed.split('\n')[0]+'\n'+invalid);
    assert.equal(fail.status,1);
    assert.doesNotMatch(fail.stderr,/secret/);
    assert.doesNotMatch(fail.stdout,/"kind":"end"/);
  }
  const search = () => JSON.parse(run(['search','A','项目']).stdout);
  assert.deepEqual(search().map((r:any) => r.revision),[2,1]);
  assert.equal(run(['forget','A']).status,0);
  assert.deepEqual(search(),[]);
});
