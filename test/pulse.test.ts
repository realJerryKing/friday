import test from 'node:test';
import assert from 'node:assert/strict';
import {discussion} from '../src/discussion.ts';

const say=(atMs:number,text:string,revision=1)=>({type:'speech' as const,segment:`s${atMs}`,id:`${atMs}:${revision}`,speaker:'合成甲',text,revision,atMs});
test('pulse uses current evidence, keeps identifiers local, and supports follow-up',async()=>{
  const d=discussion('模拟');
  d.accept(say(1,'甲方案')); d.accept(say(1,'乙方案',2)); d.accept(say(2,'再核对'));
  let sent='';
  const r=await d.query('/pulse',{model:async prompt=>{sent=prompt;return JSON.stringify([{text:'提到了乙方案',refs:[1]}]);}});
  assert.match(sent,/乙方案/); assert.doesNotMatch(sent,/合成甲|甲方案|s1/);
  assert.equal(r.source,'model'); assert.match(r.text,/〔s1 v2〕/);
  assert.equal(d.queryLocal('然后呢').focus.segment,'s1');
  const bad=await d.query('/pulse',{model:async()=>'[{"text":"假结论","refs":[3]}]'});
  assert.equal(bad.reason,'invalid-citations'); assert.doesNotMatch(bad.text,/假结论/);
});
test('pulse discards stale model output, clears at pause and excludes late pre-gap corrections',async()=>{
  const d=discussion('模拟'); d.accept(say(1,'旧内容'));
  const block=Promise.withResolvers<string>();
  const pending=d.query('/pulse',{model:()=>block.promise});
  d.boundary('pause',2); d.boundary('resume',5);
  d.accept(say(1,'更正',2)); d.accept(say(6,'新内容'));
  block.resolve('[{"text":"旧内容","refs":[1]}]');
  assert.equal((await pending).reason,'superseded');
  const view=d.queryLocal('/pulse');
  assert.match(view.text,/新内容/); assert.doesNotMatch(view.text,/更正|旧内容/);
  await d.finish(); assert.deepEqual(d.queryLocal('/pulse').evidence,[]);
});
