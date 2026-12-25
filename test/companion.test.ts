import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { companion } from '../src/companion.ts';

const run = (args:string[],input:string|Buffer='') => spawnSync(process.execPath,['src/live.ts','companion',...args],{
  timeout:5000, encoding:'utf8', input, env:{...process.env,FRIDAY_MEETING_ID:'demo',FRIDAY_STREAM_ID:'demo-stream'},
});
const parse = (output:string) => output.trim().split('\n').map(line=>JSON.parse(line));
const sources = ['zoom','tencent'] as const;

for (const provider of sources) {
  test(`${provider}: demo never reads stdin; corrected evidence flows into local answers and final report`,()=>{
    const result = run([provider,'--demo','--watch','项目'],'not-a-caption');
    assert.equal(result.status,0,result.stderr);
    const events = parse(result.stdout);
    const answer = events.filter(e=>e.kind==='answer').at(-1);
    const end = events.at(-1);
    assert.equal(end.outcome,'demo-complete');
    assert.equal(end.saved,false);
    assert.equal(end.count,3);
    assert.equal(end.summary.source,'local');
    assert.match(answer.text,/周二/);
    assert.doesNotMatch(JSON.stringify([answer,end]),/周一/);
    const section = end.minutes.sections[0];
    assert.deepEqual(answer.evidence,[section.discussion[0].evidence]);
    assert.equal(answer.evidence[0].revision,2);
    assert.deepEqual(end.summary.evidence,section.discussion.map((item:any)=>item.evidence));
    assert.equal(section.openQuestions.length,1);
    assert.equal(section.actionCandidates.length,1);
    const trial = run([provider,'--demo','--trial']);
    assert.equal(trial.status,0,trial.stderr);
    const summary = parse(trial.stdout).at(-1);
    assert.equal(summary.passed,true);
    assert.equal(summary.demo,true);
    assert.equal(summary.outcome,'demo-complete');
    assert.doesNotMatch(trial.stdout,/项目|评审|测试报告|甲|乙|demo-stream/);
  });

  test(`${provider}: a local stop cuts off later deliveries and an unexpected EOF fails the trial`,async()=>{
    const lines = readFileSync(`examples/${provider}.ndjson`,'utf8').trim().split('\n');
    for (const stop of [true,false]) {
      const ctrl = new AbortController();
      const out:Record<string,unknown>[] = [];
      async function* input() {
        yield lines[0];
        if (stop) ctrl.abort();
        yield 'this-must-not-be-parsed-after-stop';
      }
      const success = await companion({provider,meetingId:'demo',streamId:'demo-stream',sinceMs:1800000000000,
        signal:ctrl.signal,demo:false,trial:true,input:stop ? input() : (async function*(){ yield* lines; })(),
        write:e=>out.push(e)});
      assert.equal(success,stop);
      assert.equal(out.at(-1)?.passed,stop);
      assert.equal(out.at(-1)?.outcome,stop?'stopped':'interrupted');
      assert.equal(out.at(-1)?.captions,stop ? (provider==='zoom'?1:2) : 3);
      assert.equal(out.at(-1)?.detached,true);
      assert.doesNotMatch(JSON.stringify(out),/甲|乙|项目|报告|demo-stream|must-not/);
    }
  });
}

test('live input: refuse mixed rooms, control messages, oversized deliveries, truncated UTF-8 and unexpected EOF',()=>{
  const first = JSON.parse(readFileSync('examples/zoom.ndjson','utf8').split('\n')[0]);
  const now = Date.now()+60000;
  const packet = {...first, startTime:now, endTime:now+1000, timestamp:now+1500,text:'private-test'};
  const valid = JSON.stringify(packet)+'\n';
  for (const bad of ['',JSON.stringify({...packet,streamId:'private-stream'}),'{"type":"stop"}',
    'x'.repeat(65537),'{"private-code":',Buffer.from([0xe4,0xab])]) {
    const result = run(['zoom','--trial'],Buffer.concat([Buffer.from(valid),Buffer.from(bad)]));
    assert.equal(result.status,1,result.stderr);
    const end = parse(result.stdout).at(-1);
    assert.equal(end.passed,false);
    assert.equal(end.outcome,bad===''?'interrupted':'invalid-input');
    assert.equal(end.captions,1);
    assert.doesNotMatch(result.stdout+result.stderr,/private-|demo-stream|SyntaxError/);
  }
});

test('invalid companion combinations never start a source',()=>{
  for (const flags of [['zoom','--cloud'],['tencent','--save'],['tencent','--trial','--watch','项目'],
    ['zoom','--demo','--watch','--trial'],['other','--demo'],['tencent','--interactive','--trial'],
    ['zoom','--demo','--interactive','--watch','问题']]) {
    const result = run(flags);
    assert.equal(result.status,1);
    assert.equal(result.stdout,'');
  }
});
