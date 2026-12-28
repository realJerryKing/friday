import test from 'node:test';
import assert from 'node:assert/strict';
import {createManager,createEngine} from '../src/engine.ts';

test('each script completes three local question links in thirty seconds',()=>{
  let t=0;
  const {act}=createManager(()=>t);
  const original=createEngine(()=>t);
  const ids=['course','riscv','community'];
  assert.deepEqual(act('status').meetings.map(m=>m.id),ids);
  for(const id of ids)act('start',id);
  original.act('start');
  t=29999;
  for(const m of act('status').meetings)assert.equal(m.nextMs,1);
  t++;
  const {meetings}=act('status');
  assert.deepEqual(meetings[0],{id:'course',title:'课程项目评审 · 合成演练',...original.act('status')});
  assert.equal(new Set(meetings.flatMap(m=>m.rows.map(r=>r.text))).size,18);
  for(const m of meetings){
    assert.equal(m.state,'ended');
    assert.equal(m.elapsedMs,30000);
    assert.equal(m.rows.length,6);
    assert.deepEqual(m.notes.map(n=>n.refs),[['s1','s2'],['s3','s4'],['s5','s6']]);
  }
});

test('controls are scoped, validated and disposed together',()=>{
  let t=0;
  const {act,dispose}=createManager(()=>t);
  const initial=act('status');
  assert.throws(()=>act('start'));
  assert.throws(()=>act('status',''));
  assert.throws(()=>act('stop','constructor'));
  assert.throws(()=>act('reset' as never,'course'));
  assert.deepEqual(act('status'),initial);
  act('start','course');
  t=2000;
  act('start','riscv');
  t=5000;
  const paused=act('pause','course').meetings[0];
  t=9000;
  const stopped=act('stop','riscv').meetings;
  assert.deepEqual(stopped[0],paused);
  assert.equal(stopped[1].elapsedMs,7000);
  assert.equal(stopped[1].state,'ended');
  assert.deepEqual(stopped[2],initial.meetings[2]);
  act('resume','course');
  t+=1000;
  assert.deepEqual(act('start','riscv').meetings.map(m=>m.elapsedMs),[6000,0,0]);
  dispose();
  assert.throws(()=>act('status'),/Disposed/);
});
