import test from 'node:test';
import assert from 'node:assert/strict';
import {discussion} from '../src/discussion.ts';

const say=(atMs:number,text:string,revision=1)=>({type:'speech' as const,segment:`s${atMs}`,id:`${atMs}:${revision}`,speaker:'甲',text,revision,atMs});
test('clarify ambiguous citations, keep only references and advance to newest reply',async()=>{
  const d=discussion('合成');
  d.accept(say(1,'预算不够')); d.accept(say(2,'预算待定'));
  d.queryLocal('预算');
  assert.equal(d.queryLocal('然后呢？').kind,'clarify');
  assert.equal(d.queryLocal('/follow 0').kind,'clarify');
  d.accept(say(1,'重新评估',2));
  const result=d.queryLocal('/follow 2');
  assert.equal(result.reason,'revision-mismatch');
  assert.doesNotMatch(result.text,/不够/);
  d.accept(say(3,'我来跟进'));
  const next=await d.query('后来呢',{model:async()=>{throw Error('unexpected');}});
  assert.equal(next.focus.segment,'s2');
  assert.match(next.text,/我来跟进/);
  assert.equal(discussion('其他').queryLocal('/follow').kind,'clarify');
  d.boundary('pause',4); d.boundary('resume',5);
  assert.equal(d.queryLocal('/follow').kind,'clarify');
});
test('late answers cannot replace a more recent private focus',async()=>{
  const d=discussion('合成');
  d.accept(say(1,'预算')); d.accept(say(2,'测试'));
  const deferred=Promise.withResolvers<string>();
  const pending=d.query('预算',{model:()=>deferred.promise});
  d.queryLocal('/source s2');
  deferred.resolve('迟到'); await pending;
  assert.equal(d.queryLocal('然后呢').focus.segment,'s2');
  assert.equal(d.queryLocal('/cues').kind,'cues');
  d.queryLocal('不存在的关键词');
  assert.equal(d.queryLocal('/follow').kind,'clarify');
});
