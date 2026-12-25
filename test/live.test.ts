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
  assert.equal(JSON.parse(run(['ask','A','项目']).stdout).evidence.length,2);
  assert.equal(JSON.parse(run(['minutes','A']).stdout).sections[0].discussion.length,2);
  assert.equal(run(['forget','A']).status,0);
  assert.deepEqual(search(),[]);
});

test('help and invalid combinations do not start a bot or implicitly join on ask', () => {
  const run = (...args:string[]) => spawnSync(process.execPath, ['src/live.ts',...args], {
    encoding:'utf8',timeout:5000,env:{...process.env,FRIDAY_LARK_CLI:process.execPath},
  });
  assert.equal(run('join','--help').status,0);
  for (const args of [['ask','--meeting-number','123456789','--question','问题'],
    ['join','--meeting-number','123456789'],['join','--meeting-number','123456789','--leave-on-stop','--trial','--cloud']]) {
    const result = run(...args);
    assert.equal(result.status,1);
    assert.equal(result.stdout,'');
  }
});
