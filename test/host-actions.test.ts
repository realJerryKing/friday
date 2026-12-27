import test from 'node:test';
import assert from 'node:assert/strict';
import {audioMeeting} from '../src/audio.ts';
import {discussion} from '../src/discussion.ts';

async function run(commands:string[],mode='normal') {
  const events:Record<string,unknown>[]=[],writes:string[]=[];
  let command!:(line:string)=>void,now=0;
  const ok=await audioMeeting({mic:false,levelsOnly:mode==='levels',now:()=>now,emit:e=>events.push(e),
    controls:receive=>{command=receive;return ()=>{};},
    save:async draft=>{writes.push(draft);if(mode==='disk')throw Error('private-location');return 'synthetic.md';},
    connect:async(_,text)=>({write(){if(mode!=='empty')text('/save confirm',0,10);},async close(){
      if(mode==='failure')throw Error();
      if(mode!=='empty')text('末尾讨论',10,20);
    }}),
    async *capture(){
      yield JSON.stringify({channel:'remote',atMs:0,pcm:Buffer.alloc(640,4).toString('base64')});
      for(const line of commands)if(line==='wait')now+=30000;else command(line);
      command('/stop');
    }});
  return {events,writes,ok,end:events.at(-1)!};
}

test('confirmed save drains last sentence, writes one draft, ignores repeated commands',async()=>{
  const {end,writes,ok}=await run(['/save','/save confirm','/save confirm']);
  assert.ok(ok && end.saved);assert.equal(writes.length,1);assert.match(writes[0],/末尾讨论/);
});
test('speech, stale confirmations, levels, empty or interrupted sessions never write',async()=>{
  for(const commands of [[],['/save'],['/save confirm'],['/save','wait','/save confirm'],['/save','/health','/save confirm']]){
    assert.equal((await run(commands)).writes.length,0);
  }
  for(const mode of ['levels','empty','failure'])assert.equal((await run(['/save','/save confirm'],mode)).writes.length,0);
});
test('disk failure stays local and reports unsaved state',async()=>{
  const {events,end,ok}=await run(['/save','/save confirm'],'disk');
  assert.equal(ok,false);assert.equal(end.saved,false);assert.doesNotMatch(JSON.stringify(events),/private-location/);
});
test('health is private and does not replay speech',async()=>{
  const {events}=await run(['/help','/health']);
  const health=events.find(e=>e.kind==='health');assert.ok(health);
  assert.doesNotMatch(JSON.stringify(health),/save confirm/);
});
test('technical retrieval preserves quotes and avoids substring matches',()=>{
  const d=discussion('Friday');
  for(const [i,text] of ['RISC-V 怎么验证？','采用 riscv 原型。','训练 train','SystemVerilog'].entries()){
    d.accept({type:'speech',id:`s${i}`,segment:`s${i}`,speaker:'合成',revision:1,atMs:i,text});
  }
  const result=d.queryLocal('RISC V');assert.ok('text' in result);assert.match(result.text,/RISC-V/);assert.match(result.text,/riscv/);
  for(const key of ['AI','Verilog'])assert.equal((d.queryLocal(key) as {reason:string}).reason,'no-evidence');
  assert.match(JSON.stringify(d.queryLocal('/review')),/riscv/);
});
