import test from 'node:test';
import assert from 'node:assert/strict';
import {discussion} from '../src/discussion.ts';

const speech=(segment:string,atMs=1,revision=1)=>({type:'speech' as const,segment,atMs,revision,
  id:segment+revision,speaker:'合成',text:'普通陈述'+segment});

test('revising an evicted tie retains original order in rolling evidence',()=>{
  const d=discussion('Friday');
  for(const name of 'abcde')d.accept(speech(name));
  d.accept(speech('a',1,2));
  const result=d.queryLocal('/pulse');
  assert.ok('evidence' in result);
  assert.deepEqual(result.evidence.map(r=>r.segment),['b','c','d','e']);
});

test('zero-duration pause still separates threads',()=>{
  const d=discussion('Friday');
  d.accept(speech('a'));d.boundary('pause',2);d.boundary('resume',2);d.accept(speech('b',2));
  const result=d.queryLocal('/thread a');
  assert.ok('boundary' in result && result.boundary==='gap');
  assert.equal(result.evidence.length,1);
});

test('cancelled pulse never seeds unseen follow-up references',async()=>{
  const d=discussion('Friday');d.accept(speech('a'));
  const controller=new AbortController();
  const task=d.query('/pulse',{signal:controller.signal,model:()=>new Promise(()=>{})});
  controller.abort();await task;
  assert.equal(d.queryLocal('/follow 1').kind,'clarify');
});
