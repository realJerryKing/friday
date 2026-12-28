import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine} from '../src/engine.ts';

test('rehearsal freezes the synthetic clock, finishes and restarts with fresh evidence',()=>{
  let t=12;
  const e=createEngine(()=>t);
  assert.equal(e.act('status').state,'idle');
  const initial=e.act('start');
  assert.equal(initial.rows.length,1);
  t+=initial.nextMs!;
  const paused=e.act('pause');
  assert.deepEqual(paused.notes[0].refs,['s1','s2']);
  t+=90000;
  assert.deepEqual(e.act('status'),paused);
  assert.deepEqual(e.act('start'),paused);
  assert.equal(e.act('resume').elapsedMs,paused.elapsedMs);
  t+=10000;
  assert.deepEqual(e.act('status').notes.map(n=>n.refs),[['s1','s2'],['s3','s4']]);
  t+=30000;
  const end=e.act('status');
  assert.equal(end.state,'ended');assert.equal(end.rows.length,6);
  assert.equal(end.nextMs,undefined);
  assert.deepEqual(end.notes.map(n=>n.refs),[['s1','s2'],['s3','s4'],['s5','s6']]);
  for(const note of end.notes)for(const ref of note.refs)assert.ok(end.rows.some(r=>r.id===ref));
  assert.deepEqual(e.act('start'),initial);
  e.dispose();assert.throws(()=>e.act('status'));
});
