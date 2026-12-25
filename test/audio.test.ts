import test from 'node:test';
import assert from 'node:assert/strict';
import {audioMeeting,meter} from '../src/audio.ts';
import {parseAudio} from '../src/windows-audio.ts';

test('explicit source, exact FILETIME, consent and destination required',()=>{
  const args=['--pid','152','--started','133123456789012345','--consent','--levels'];
  assert.deepEqual(parseAudio(args),{mic:false,cloud:false,native:args.slice(0,4)});
  assert.ok(parseAudio([...args.slice(0,5),'--deepgram','--mic']).cloud);
  for (const invalid of [args.slice(0,5),args.filter(s=>s!=='--consent'),[...args,'--all'],args.with(1,'0'),args.with(3,'1')]) {
    assert.throws(()=>parseAudio(invalid));
  }
});

function frame(channel='remote',atMs=0) {
  return JSON.stringify({channel,atMs,pcm:Buffer.alloc(640,3).toString('base64')});
}

test('stop during second handshake closes the first connection without starting capture',async()=>{
  let stop:()=>void, closed=0, starts=0, outcome:unknown;
  await audioMeeting({mic:true,now:()=>0,emit:e=>{outcome=e.outcome;},
    controls:receive=>{stop=()=>receive('/stop');return ()=>{};},
    async connect(channel,_,__,signal){
      if(channel==='mic') { stop(); signal.throwIfAborted(); }
      return {write(){},async close(){closed++;}};
    },
    async *capture(){starts++;}
  });
  assert.equal(closed,1);
  assert.equal(starts,0);
  assert.equal(outcome,'stopped');
});

test('level changes have a 300ms release and do not gate audio',()=>{
  const read=meter();
  assert.equal(read(Buffer.alloc(640)),undefined);
  assert.equal(read(Buffer.alloc(640,4)),true);
  for (let i=0;i<14;i++) assert.equal(read(Buffer.alloc(640)),undefined);
  assert.equal(read(Buffer.alloc(640)),false);
});

test('separate tracks share time; pause discards buffered frames and resumes in a new epoch',async()=>{
  let control:(s:string)=>void, late:()=>void, clock=0, starts=0, writes=0, closes=0;
  const events:any[]=[];
  const ok=await audioMeeting({mic:true,now:()=>clock,
    controls:receive=>{control=receive; return ()=>{};},
    emit:e=>{events.push(e); if (e.state==='paused') {clock=3000;control('/resume');}},
    connect:async (channel,send,fail)=>{
      const epoch=clock;
      return {write(data){assert.equal(data.length,640);writes++;},async close(){
        closes++;
        send(`${channel} 项目 ${epoch}`,channel==='remote'?10:0,20);
        if (!epoch) late=()=>{send('失效',0,20);fail();};
      }};
    },
    async *capture(signal){
      starts++;
      yield frame(); yield frame('mic');
      if (clock===0) control('/pause');
      else {late();control('项目');control('/stop');}
      assert.ok(signal.aborted);
      yield frame('mic',20);
    }});
  assert.ok(ok); assert.equal(starts,2);assert.equal(writes,4);assert.equal(closes,4);
  assert.deepEqual(events.filter(e=>e.kind==='upsert').map(e=>e.row.atMs),[10,0,3010,3000]);
  assert.equal(events.at(-1).count,4);
  assert.deepEqual(events.at(-1).digest.warnings,['paused']);
  assert.deepEqual(events.at(-1).minutes.gaps,[{start:11,end:3000}]);
  assert.deepEqual(events.at(-1).minutes.sections[0].discussion.map((d:any)=>d.speaker),
    ['本机麦克风','应用音频','本机麦克风','应用音频']);
});

test('unauthorized mic, malformed PCM, clock gap, lost device, ASR failure and bare EOF fail closed',async()=>{
  for (const input of [frame('mic'),frame('remote',20),'{}','lost','asr','eof']) {
    let writes=0,closed=false, outcome:unknown;
    const ok=await audioMeeting({mic:false,now:()=>0,controls:()=>()=>{},emit:e=>{outcome=e.outcome;},
      connect:async (_,send,fail)=>({write(){writes++;send('测试',0,20);if(input==='asr')fail();},async close(){closed=true;}}),
      async *capture(){
        if(input==='lost')throw Error();
        yield input==='eof'||input==='asr'?frame():input;
        if(input==='asr')yield frame('remote',20);
      }});
    assert.equal(ok,false); assert.equal(outcome,'interrupted'); assert.ok(closed);
    assert.equal(writes,['eof','asr'].includes(input)?1:0);
  }
});
