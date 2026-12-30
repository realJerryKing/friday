import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {record,recordingArgs} from '../src/podcast-worker.ts';

const start={type:'podcast',mic:true,recordConsent:true,pid:42,started:'123456789012345678',parent:tmpdir()};
test('transcription permission alone cannot start recording',()=>{
  for(const bad of [{recordConsent:false,consent:true},{mic:false},{type:'rehearse'},{parent:'relative'},{started:'123'}])
    assert.throws(()=>recordingArgs({...start,...bad}));
  assert.deepEqual(recordingArgs(start).args,['--pid','42','--started',start.started,'--mic','--podcast']);
});
function packet(channel:string,atMs:number,value:number){
  return JSON.stringify({channel,atMs,pcm:Buffer.alloc(2880,value).toString('base64')});
}
test('pause seals before acknowledgement, rejects pending audio and reopens at zero',async t=>{
  const root=mkdtempSync(join(tmpdir(),'friday-podcast-worker-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  let receive!:(cmd:'pause'|'resume'|'stop')=>void,opens=0,closed=0;
  const events:Record<string,unknown>[]=[];
  await record(root,{
    listen(cb){receive=cb;return ()=>{};},
    async *capture(signal){
      opens++;
      try{
        yield packet('remote',0,opens);yield packet('mic',0,opens+2);
        receive(opens===1?'pause':'stop');
        assert(signal.aborted);yield packet('remote',20,99);yield packet('mic',20,99);
      }finally{closed++;}
    },
    emit(event){
      events.push(event);
      if(event.state==='paused'){
        assert.equal(closed,1);
        assert.equal(readFileSync(join(String(event.dir),'000001','host.wav')).length,2924);
        receive('resume');
      }
    }
  });
  assert.equal(closed,2);
  const end=events.at(-1)!;
  assert.equal(end.outcome,'stopped');assert.equal(end.durationMs,40);
  assert.equal(readFileSync(join(String(end.dir),'000002','guests.wav'))[44],2);
  assert.doesNotMatch(JSON.stringify(events),/pcm|Buffer/);
});
test('unexpected EOF retains complete pairs, not an orphan guest packet',async t=>{
  const root=mkdtempSync(join(tmpdir(),'friday-podcast-worker-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const events:Record<string,unknown>[]=[];
  await record(root,{listen:()=>()=>{},emit:e=>events.push(e),async *capture(){
    yield packet('remote',0,1);yield packet('mic',0,2);yield packet('remote',20,3);
  }});
  const end=events.at(-1)!;
  assert.equal(end.outcome,'interrupted');assert.equal(end.reason,'capture');assert.equal(end.durationMs,20);
  assert.equal(readFileSync(join(String(end.dir),'000001','guests.wav')).length,2924);
});
