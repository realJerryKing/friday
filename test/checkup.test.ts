import test from 'node:test';
import assert from 'node:assert/strict';
import {checkup} from '../scripts/checkup.ts';
import {preflight} from '../scripts/preflight.ts';

test('offline checkup gates both stages and never prints child data',()=>{
  const info={...preflight(),platform:'linux' as const,offlineRehearsalReady:true,windowsLocalReady:false,hints:[]};
  const log:string[]=[],calls:boolean[]=[];
  const run=(restart:boolean)=>{calls.push(restart);return {ok:true,channels:2,rows:4,epochs:restart?2:1,mockCalls:Number(restart),text:'private'};};
  const write=(line:string)=>log.push(line);
  assert.equal(checkup(()=>({...info,offlineRehearsalReady:false}),run,write),1);
  assert.deepEqual(calls,[]);
  assert.equal(checkup(()=>info,run,write),0);
  assert.deepEqual(calls,[false,true]);
  assert.equal(checkup(()=>info,()=>{throw Error('private');},write),1);
  assert.equal(checkup(()=>info,()=>run(false),write),1);
  assert.doesNotMatch(log.join(''),/private/);
});
