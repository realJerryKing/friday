import assert from 'node:assert/strict';
import test from 'node:test';
import {audioHealth} from '../src/health.ts';

const row=(speaker:string,atMs:number,text='合成测试内容')=>
  ({kind:'upsert',row:{speaker,atMs,text,id:'synthetic-secret'}});
const remote='应用音频', mic='本机麦克风';

test('health counts activity starts and returns detached, anonymous snapshots',()=>{
  const {observe,snapshot}=audioHealth();
  assert.deepEqual(snapshot().channels,{remote:{active:false,activityCount:0,confirmed:0}});
  observe({kind:'state',state:'connecting',channels:['remote','mic']});
  for (const active of [true,true,false,true]) observe({kind:'activity',channel:'remote',active});
  assert.match(String(snapshot().advice),/等待断句.*麦克风/);
  observe(row(remote,0));
  observe(row('synthetic-secret',1));
  observe({kind:'coach',text:'synthetic-secret'});
  const before=snapshot();
  assert.equal(before.kind,'health');
  assert.doesNotMatch(JSON.stringify(before),/合成测试|synthetic-secret|本机麦克风|[a-f0-9]{64}/);
  observe({kind:'end'});
  assert.deepEqual(before.channels,{
    remote:{active:true,activityCount:2,confirmed:1},mic:{active:false,activityCount:0,confirmed:0},
  });
  assert.notDeepEqual(before.channels,snapshot().channels);
});

test('health pairs nearby cross-channel finals once, ignoring short responses',()=>{
  const {observe,snapshot}=audioHealth();
  observe(row(mic,4000,'合成，测试内容！'));
  observe(row(remote,1000));
  observe(row(remote,1100));
  observe(row(remote,1200));
  observe(row(mic,4201));
  observe(row(remote,5000,'好的'));
  observe(row(mic,5001,'好的'));
  assert.equal(snapshot().suspectedDuplicates,1);
  assert.match(String(snapshot().advice),/串音/);
});

test('pause, reconnect and bounded history prevent stale matches',()=>{
  for (const state of ['paused','connecting','overflow']) {
    const {observe,snapshot}=audioHealth();
    observe(row(remote,0));
    if (state==='overflow') {
      for (let i=0;i<64;i++) observe(row(remote,i+1,'合成占位'+i));
    } else observe({kind:'state',state});
    observe(row(mic,80));
    assert.equal(snapshot().suspectedDuplicates,0);
  }
});
