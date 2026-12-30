import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {podcastSession} from '../src/podcast-session.ts';
import {blockBytes} from '../src/podcast-wav.ts';

const buf=Buffer.alloc(blockBytes,1);
function setup(t:{after:(fn:()=>void)=>void}){
  const root=mkdtempSync(join(tmpdir(),'friday-session-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  let free=2e9;
  const session=podcastSession(root,()=>free);
  return {session,setFree:(n:number)=>{free=n;},track:(n:number)=>readFileSync(join(session.status().dir,String(n).padStart(6,'0'),'host.wav'))};
}

test('automatic rotation, pause exclusion, delayed previous epoch and stop',t=>{
  const {session:s,track}=setup(t);
  for(let i=0;i<3001;i++)s.append(1,i*20,buf,buf);
  s.pause();assert.equal(track(1).length,8640044);
  assert.equal(s.append(1,60020,buf,buf),false);
  s.resume();assert.equal(s.append(1,0,buf,buf),false);
  assert(s.append(2,0,buf,buf));s.stop();s.resume();
  assert.equal(s.status().durationMs,60040);assert.equal(s.status().state,'stopped');
  assert.equal(track(2).length,44+blockBytes);assert.equal(track(3).length,44+blockBytes);
});

test('warn before reserve, then finalize instead of silently losing data',t=>{
  const {session:s,setFree,track}=setup(t);setFree(90e6);
  for(let i=0;i<50;i++)s.append(1,i*20,buf,buf);
  assert(s.status().lowSpace);setFree(0);
  assert.throws(()=>s.append(1,1000,buf,buf),/space/);
  assert.equal(track(1).length,44+50*blockBytes);assert.equal(s.status().state,'failed');
});

test('a clock gap seals the good prefix and rejects later blocks',t=>{
  const {session:s,track}=setup(t);s.append(1,0,buf,buf);
  assert.throws(()=>s.append(1,40,buf,buf),/clock/);
  assert(!s.append(1,20,buf,buf));assert.equal(track(1).length,44+blockBytes);
});
