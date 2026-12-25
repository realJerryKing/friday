import test from 'node:test';
import assert from 'node:assert/strict';
import {audioMeeting} from '../src/audio.ts';

for(const cause of ['connect','recognizer','recognizer-output','capture','frame','drain']) {
  test(`interrupt: ${cause} stops once and preserves only confirmed evidence`,async()=>{
    const events:Record<string,unknown>[]=[];
    const frame=JSON.stringify({atMs:0,channel:'remote',pcm:Buffer.alloc(640).toString('base64')});
    let command!:(s:string)=>void,opens=0;
    const secret=Error('sensitive diagnostic');
    const ok=await audioMeeting({mic:false,now:()=>0,emit:e=>events.push(e),
      controls:cb=>{command=cb;return ()=>{};},
      async connect(_,text,fail){
        opens++;
        if(cause==='connect')throw secret;
        return {write(){
          text('确认内容',0,20);
          if(cause==='recognizer') fail();
          if(cause==='recognizer-output') text('无效',80,120);
        },async close(){
          if(cause==='drain') throw secret;
          text('失效尾句',0,20);throw secret;
        }};
      },
      async *capture(){
        yield frame;
        if(cause==='frame') yield 'sensitive diagnostic';
        if(cause==='capture') throw secret;
        command('/stop');
      }});
    assert(!ok);assert.equal(opens,1);
    const count=cause==='connect'?0:1;
    const advice=events.at(-2)!;
    assert.equal(advice.kind,'recovery');assert.equal(advice.reason,cause);
    assert.equal(advice.confirmed,count);assert.equal(advice.automaticRetry,false);
    const end=events.at(-1)!;
    assert.equal(end.outcome,'interrupted');assert.equal(end.count,count);assert.equal(end.saved,false);
    assert.doesNotMatch(JSON.stringify(events),/sensitive diagnostic|失效尾句|无效"/);
    if(count)assert.match(JSON.stringify(end),/确认内容/);
  });
}
