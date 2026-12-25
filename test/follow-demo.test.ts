import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { rehearseFollow } from '../src/follow-demo.ts';

const run = (flags:string[],input='')=>spawnSync(process.execPath,['src/live.ts','follow','--demo',...flags],{
  timeout:5000,encoding:'utf8',input,env:{...process.env,FRIDAY_LARK_CLI:'not-an-absolute-path'},
});
const parse = (stdout:string)=>stdout.trim().split('\n').map(line=>JSON.parse(line));

test('offline Feishu trial uses synthetic pages, exercises a revision and labels every output',()=>{
  const result = run(['--trial'],'ignored-private-question\n/stop\n');
  assert.equal(result.status,0,result.stderr);
  const events = parse(result.stdout);
  assert.ok(events.every(e=>e.demo===true && e.provider==='feishu'));
  assert.deepEqual(events.filter(e=>e.kind==='answer').map(e=>e.references),[2,3]);
  assert.equal(events.filter(e=>e.kind==='first-caption').length,1);
  assert.equal(events.at(-1).passed,true);
  assert.equal(events.at(-1).captions,3);
  assert.equal(events.at(-1).detached,true);
  assert.doesNotMatch(result.stdout+result.stderr,/项目|周一|周二|甲|乙|f1|history|private|012345678|900000000|joining|left/);
});

test('offline Feishu interactive accepts questions after corrections, then discards late input',()=>{
  for (const stop of ['/stop\n/brief\n','']) {
    const result = run([],`项目哪天评审？\n/source 〔f1 v1〕\n/digest\n${stop}`);
    assert.equal(result.status,0,result.stderr);
    const events = parse(result.stdout);
    assert.ok(events.every(e=>e.demo===true));
    assert.deepEqual(events.filter(e=>e.kind==='upsert').map(e=>e.row.revision),[1,1,2,1]);
    const responses = events.slice(events.findIndex(e=>e.state==='ready-for-questions')+1);
    assert.deepEqual(responses.map(e=>e.kind),['answer','source-context','digest','state','end']);
    assert.equal(responses[1].reason,'revision-mismatch');
    assert.deepEqual(responses[0].evidence,[responses[1].focus]);
    assert.match(responses[0].text,/周二/);
    assert.doesNotMatch(JSON.stringify(responses),/周一|历史发言/);
    assert.equal(responses.at(-1).saved,false);
    assert.equal(responses.at(-1).count,3);
    assert.deepEqual(responses.at(-1).digest.highlights,responses[2].highlights);
  }
});

test('a demo cannot be mixed with real meeting targets, storage, auth checks or cloud requests',()=>{
  for (const flags of [['--meeting-number','012345678'],['--check'],['--save'],['--cloud'],['--trial','--trial']]) {
    const result = run(flags);
    assert.equal(result.status,1);
    assert.equal(result.stdout,'');
  }
});

test('cancelling during the first demo page cannot certify the entire rehearsal',async()=>{
  const ctrl = new AbortController();
  const output:Record<string,unknown>[] = [];
  assert.equal(await rehearseFollow(ctrl.signal,event=>{
    output.push(event);
    if (event.kind==='answer') ctrl.abort();
  }),false);
  assert.equal(output.at(-1)?.passed,false);
  assert.deepEqual(output.at(-1)?.failures,['unexpected-end']);
});
