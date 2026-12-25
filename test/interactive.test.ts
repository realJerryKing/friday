import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import type { Writable } from 'node:stream';
import test from 'node:test';
import { attend } from '../src/attend.ts';

for (const provider of ['zoom','tencent']) {
  test(`${provider}: private demo questions see the latest evidence, then stop`,()=>{
    const result = spawnSync(process.execPath,['src/live.ts','companion',provider,'--demo','--interactive'],{
      encoding:'utf8',timeout:5000,input:['项目','/brief','x'.repeat(501),'无关词汇','/stop','测试报告'].join('\n')+'\n',
    });
    assert.equal(result.status,0,result.stderr);
    const events = result.stdout.trim().split('\n').map(s=>JSON.parse(s));
    const after = events.slice(events.findIndex(e=>e.state==='ready-for-questions')+1);
    assert.deepEqual(after.map(e=>e.kind),['answer','brief','warning','answer','state','end']);
    assert.equal(after[0].evidence[0].revision,2);
    assert.match(after[0].text,/周二/);
    assert.deepEqual(after[1].evidence,after.at(-1).summary.evidence);
    assert.equal(after[2].reason,'question-limit');
    assert.equal(after[3].reason,'no-evidence');
    assert.doesNotMatch(JSON.stringify(after),/周一|无关词汇|xxx/);
  });
}

test('interactive: live caption fd is isolated from stdin, stop wakes idle reads and EOF fails',
  {timeout:12000}, async t=>{
    const fixture = JSON.parse(readFileSync('examples/zoom.ndjson','utf8').split('\n')[0]);
    for (const stop of [true,false]) {
      const proc = spawn(process.execPath,['src/live.ts','companion','zoom','--interactive'],{
        env:{...process.env,FRIDAY_MEETING_ID:'demo',FRIDAY_STREAM_ID:'demo-stream'},
        stdio:['pipe','pipe','inherit','pipe'],timeout:5000,
      });
      t.after(()=>{if (proc.exitCode===null) proc.kill();});
      const closed = once(proc,'close');
      const pipe = proc.stdio[3] as Writable;
      const output:Record<string,any>[] = [];
      for await (const line of createInterface({input:proc.stdout!})) {
        const event = JSON.parse(line);
        output.push(event);
        if (event.state==='ready-for-questions') {
          const now = Date.now()+1000;
          pipe.write(JSON.stringify({...fixture,text:'/stop',startTime:now,endTime:now+1,timestamp:now+2})+'\n');
        }
        if (event.kind==='upsert') proc.stdin!.write('/brief\n');
        if (event.kind==='brief') {
          assert.match(event.text,/\/stop/);
          if (stop) proc.stdin!.write('/stop\n');
          else pipe.end();
        }
      }
      assert.equal((await closed)[0],stop ? 0 : 1);
      assert.equal(output.filter(e=>e.kind==='brief').length,1);
      assert.equal(output.at(-1)?.outcome,stop ? 'stopped' : 'interrupted');
    }
  });

test('follow: questions during an outstanding read never poll again or outlive the session',async()=>{
  const ctrl = new AbortController();
  const target = '123456789', id = '9000000000000000001', sinceMs = 1800000000000;
  const output:Record<string,any>[] = [];
  const commands:string[] = [];
  let ask!:(line:string)=>void, removed = 0;
  const reply = (data:unknown)=>JSON.stringify({ok:true,identity:'user',data});
  const ok = await attend({mode:'follow',target,sinceMs,signal:ctrl.signal,interval:1,
    emit:e=>output.push(e),questions:handler=>{ask=handler;return ()=>{removed++;};},
    cli:async args=>{
      commands.push(args[1]);
      if (commands.length===1) return reply({meetings:[{meeting_no:target,meeting_id:id}]});
      if (commands.length===2) return reply({meeting:{id,start_time:'1800000000'},has_more:false,
        events:[{event_type:'transcript_received',event_id:'e',payload:{transcript_received_items:[
          {sentence_id:'s1',start_time_ms:String(sinceMs),text:'项目改到周二。'},
        ]}}]});
      ask('项目');ask('/brief');ctrl.abort();ask('项目');
      return reply({});
    }});
  assert.equal(ok,true);
  assert.equal(removed,1);
  ask('/brief');
  assert.deepEqual(commands,['+meeting-list-active','+meeting-events','+meeting-events']);
  assert.deepEqual(output.slice(-4).map(e=>e.kind),['answer','brief','state','end']);
  assert.match(output.at(-4)?.text,/周二/);
  assert.deepEqual(output.at(-3)?.evidence,output.at(-1)?.summary.evidence);
});
