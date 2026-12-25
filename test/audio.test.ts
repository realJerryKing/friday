import test from 'node:test';
import assert from 'node:assert/strict';
import {audioMeeting,meter} from '../src/audio.ts';
import {parseAudio} from '../src/windows-audio.ts';

test('explicit source, exact FILETIME, consent and destination required',()=>{
  const args=['--pid','152','--started','133123456789012345','--consent','--levels'];
  assert.deepEqual(parseAudio(args),{mic:false,mode:'--levels',native:args.slice(0,4)});
  for (const mode of ['--local','--deepgram']) {
    assert.deepEqual(parseAudio([...args.slice(0,5),mode,'--mic']),{mic:true,mode,native:[...args.slice(0,4),'--mic']});
  }
  assert.throws(()=>parseAudio([...args.slice(0,5),'--local','--deepgram']));
  for (const invalid of [args.slice(0,5),args.filter(s=>s!=='--consent'),[...args,'--all'],args.with(1,'0'),args.with(3,'1')]) {
    assert.throws(()=>parseAudio(invalid));
  }
});

function frame(channel='remote',atMs=0) {
  return JSON.stringify({channel,atMs,pcm:Buffer.alloc(640,3).toString('base64')});
}

test('both handshakes start together and capture waits for both',async()=>{
  const remote=Promise.withResolvers<void>();
  const events:string[]=[];
  let stop:()=>void;
  const meeting=audioMeeting({mic:true,now:()=>0,emit:()=>{},
    controls:receive=>{stop=()=>receive('/stop');return ()=>{};},
    async connect(channel){
      events.push(channel);
      if(channel==='remote') await remote.promise;
      events.push(`${channel} ready`);
      return {write(){},async close(){}};
    },
    async *capture(){events.push('capture');stop();}
  });
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.deepEqual(events,['remote','mic','mic ready']);
  remote.resolve();
  await meeting;
  assert.deepEqual(events.slice(3),['remote ready','capture']);
});

test('handshake failure aborts the peer and closes even a late success before ending',async()=>{
  const events:string[]=[];
  await audioMeeting({mic:true,now:()=>0,controls:()=>()=>{},
    emit:e=>{if(e.kind==='end') events.push(String(e.outcome));},
    async connect(channel,_,__,signal){
      if(channel==='mic') throw Error('unavailable');
      await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
      events.push('aborted');
      await new Promise<void>(resolve=>setImmediate(resolve));
      return {write(){},async close(){events.push('closed');}};
    },
    async *capture(){events.push('capture');}
  });
  assert.deepEqual(events,['aborted','closed','interrupted']);
});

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
  assert.deepEqual(events.filter(e=>e.kind==='audio-summary').map(e=>[e.channel,e.receivedMs,e.aboveThresholdMs]),
    [['remote',40,40],['mic',40,40]]);
  assert.deepEqual(events.at(-1).digest.warnings,['paused']);
  assert.deepEqual(events.at(-1).minutes.gaps,[{start:11,end:3000}]);
  assert.deepEqual(events.at(-1).minutes.sections[0].discussion.map((d:any)=>d.speaker),
    ['本机麦克风','应用音频','本机麦克风','应用音频']);
});

test('only operator controls can enable tracking; stop watching preserves final evidence',async()=>{
  const events:any[]=[];
  let command!:(line:string)=>void;
  const texts=['/track on','谁来验证芯片？','我来整理报告。'];
  const ok=await audioMeeting({mic:false,now:()=>0,emit:e=>events.push(e),
    controls:receive=>{command=receive;return ()=>{};},
    connect:async (_,send)=>({write(){send(texts.shift()!,0,20);},async close(){}}),
    async *capture(){
      yield frame(); command('/track on');
      yield frame('remote',20); command('/track off');
      yield frame('remote',40); command('/stop');
    }});
  assert.ok(ok);
  const snapshots=events.filter(e=>e.kind==='tracking');
  assert.equal(snapshots.length,2);
  assert.equal(snapshots[0].openQuestions.length,0);
  assert.equal(snapshots[1].openQuestions[0].evidence.segment,'a2');
  assert.equal(events.at(-1).tracking.actionCandidates[0].evidence.segment,'a3');
});

test('coach is private opt-in, rate limited, and ignores matching replies',async()=>{
  const hints:unknown[]=[];
  let command!:(line:string)=>void;
  const q='芯片预算是多少？';
  const texts=['/coach on',q,'甲','乙','丙',q,'芯片预算十万元。','乙','丙',q,'甲','乙','丙',q,'甲','乙','丙',q,'甲','乙','丙'];
  let i=0;
  await audioMeeting({mic:false,now:()=>i*20,emit:e=>{if(e.kind==='coach') hints.push(e.question);},
    controls:receive=>{command=receive;return ()=>{};},
    connect:async (_,send)=>({write(){send(texts[i],i*20,i*20+20);},async close(){}}),
    async *capture(){
      for(;i<texts.length;i++){
        if(i===5) command('/coach on');
        if(i===17) command('/coach off');
        yield frame('remote',i*20);
      }
      command('/stop');
    }});
  assert.deepEqual(hints,[{segment:'a10',atMs:180,revision:1}]);
});

test('coach never connects an earlier question to speech after a pause',async()=>{
  let command!:(line:string)=>void;
  let pass=0,hints=0;
  const ok=await audioMeeting({mic:false,now:()=>pass*1000,emit:e=>{
    if(e.kind==='coach') hints++;
    if(e.kind==='state' && e.state==='paused') command('/resume');
  },controls:receive=>{command=receive;return ()=>{};},
    connect:async (_,send)=>{let at=0; return {write(){send(pass===1?'芯片采购需要多久？':'收到。',at,at+20);at+=20;},async close(){}};},
    async *capture(){
      pass++;
      if(pass===1){command('/coach on');yield frame();command('/pause');}
      else {for(let t=0;t<60;t+=20) yield frame('remote',t);command('/stop');}
    }});
  assert(ok);assert.equal(pass,2);assert.equal(hints,0);
});

test('diagnostics distinguish missing frames, silence and signal without counting meter release',async()=>{
  for(const samples of [[],[0,0],[3,0,0]]) {
    const summaries:unknown[]=[];
    let stop:()=>void;
    await audioMeeting({mic:false,now:()=>0,emit:e=>{if(e.kind==='audio-summary') summaries.push(e);},
      controls:receive=>{stop=()=>receive('/stop');return ()=>{};},
      connect:async()=>({write(){},async close(){}}),
      async *capture(){
        for(const [index,value] of samples.entries()) yield JSON.stringify({channel:'remote',atMs:index*20,pcm:Buffer.alloc(640,value).toString('base64')});
        stop();
      }});
    assert.deepEqual(summaries,[{kind:'audio-summary',channel:'remote',receivedMs:samples.length*20,
      aboveThresholdMs:samples[0]?20:0,status:!samples.length?'no-frames':samples[0]?'signal-detected':'below-threshold'}]);
  }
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
