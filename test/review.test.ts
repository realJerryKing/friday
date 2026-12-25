import test from 'node:test';
import assert from 'node:assert/strict';
import {discussion} from '../src/discussion.ts';

const say=(atMs:number,text:string,revision=1)=>({type:'speech' as const,segment:`s${atMs}`,id:`${atMs}:${revision}`,speaker:'模拟',text,revision,atMs});
test('review stays local and numbered follow-up tracks a corrected question',async()=>{
  const d=discussion('模拟');
  d.accept(say(1,'芯片预算是多少？')); d.accept(say(2,'芯片预算为十万元。'));
  d.accept(say(3,'采购周期多久？'));
  let called=false;
  const r=await d.query('/review',{model:async()=>{called=true;return 'no';}});
  assert.equal(called,false);
  assert(r.kind==='review' && 'items' in r);
  const match=r.items.find(i=>i.question.segment==='s1')!;
  assert.equal(match.response?.segment,'s2');
  d.accept(say(1,'场地在哪里？',2));
  const follow=d.queryLocal('/follow '+match.index);
  assert('reason' in follow && follow.reason==='revision-mismatch');
  const updated=d.queryLocal('/review');
  assert('items' in updated && updated.items.every(i=>!i.response));
});
test('review excludes paused material, escapes both sides in the draft',()=>{
  const d=discussion('模拟');
  d.accept(say(1,'芯片预算是多少？')); d.boundary('pause',2);
  d.accept(say(3,'芯片预算一元')); d.boundary('resume',4);
  d.accept(say(5,'芯片预算二元')); d.accept(say(6,'采购合同何时签署？<b>'));
  d.accept(say(7,'采购合同明天签署。<img>'));
  const r=d.queryLocal('/report');
  assert('markdown' in r);
  const section=r.markdown.split('## 问题与后续发言')[1];
  assert.match(section,/未匹配/); assert.match(section,/可能相关.*〔s7 v1〕/);
  assert.doesNotMatch(section,/一元|二元|<b>|<img>/);
});
