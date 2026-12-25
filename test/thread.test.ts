import test from 'node:test';
import assert from 'node:assert/strict';
import {localQuery} from '../src/runtime.ts';
import {replay} from '../src/meeting.ts';
import {discussion} from '../src/discussion.ts';

const say=(atMs:number,text='讨论',revision=1)=>({type:'speech' as const,segment:`s${atMs}`,id:`${atMs}:${revision}`,speaker:'甲',text,revision,atMs});
test('follow a corrected citation without crossing pauses or using inference', async()=>{
  const core=discussion('演练');
  core.accept(say(1,'周一')); core.accept(say(2,'谁来？'));
  core.boundary('pause',3); core.boundary('resume',5);
  core.accept(say(6,'另一段')); core.accept(say(1,'周二',2));
  core.warn('paused');
  let called=false;
  const model=async()=>{called=true;return '模型';};
  const thread=await core.query('/thread 〔s1 v1〕',{model});
  assert.equal(thread.reason,'revision-mismatch');
  assert.equal(thread.boundary,'gap');
  assert.deepEqual(thread.warnings,['paused']);
  assert.match(thread.text,/周二.*\n.*谁来/);
  assert.doesNotMatch(thread.text,/周一|另一段/);
  const report=await core.query('/report',{model});
  assert.match(report.markdown,/周二/);
  assert.doesNotMatch(report.markdown,/周一/);
  assert.equal(called,false);
});
test('thread respects topic and length boundaries and refuses unknown sources',()=>{
  const view=replay({title:'模拟',agenda:['一','二'],events:[...Array.from({length:8},(_,i)=>say(i)),
    {type:'topic',topic:2,atMs:8,id:'switch'},say(9)]}).shared;
  assert.equal(localQuery(view,'/thread s0').evidence.length,6);
  assert.equal(localQuery(view,'/thread s6').boundary,'topic');
  assert.equal(localQuery(view,'/thread s9').boundary,'latest');
  assert.equal(localQuery(view,'/thread unknown').reason,'no-evidence');
});
