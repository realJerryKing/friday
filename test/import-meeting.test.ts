import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captions,review,runImport,verify} from '../src/import-meeting.ts';

const sample={id:7,t0:1.234,t1:3.5,source:'mic',speaker:1,text:'决定周五演练。',refined:'决定周六演练。'};
const line=JSON.stringify(sample);
test('source seconds, track, raw text and stable IDs survive sorting',()=>{
  const r=review(line+'\r\n'+JSON.stringify({...sample,id:'b',source:'remote',t0:0,text:'如何测试？'}));
  assert.deepEqual(r.rows.map(x=>[x.id,x.sourceId,x.atMs,x.speaker]),[['2','b',0,'remote:#1'],['1','7',1234,'mic:#1']]);
  const c=r.draft.find(x=>x.kind==='decision')!.citation;
  assert.equal(c.quote,sample.text);assert.equal(c.endMs,3500);assert.ok(verify(r.rows,c));
  for(const mismatch of [{speaker:'remote:#1'},{atMs:0},{endMs:3333},{id:'2'},{sourceId:'b'},{quote:sample.refined},{quote:''}])
    assert.equal(verify(r.rows,{...c,...mismatch}),false);
});
test('an invalid or ambiguous line rejects the entire meeting',()=>{
  for(const patch of [{id:'7'},{id:null},{t0:-1},{t1:0},{text:''},{t1:'bad'},{text:'\x1b[31m'}])
    assert.throws(()=>captions(line+'\n'+JSON.stringify({...sample,id:8,...patch})),/line 2$/);
  assert.throws(()=>captions(' '));assert.throws(()=>captions('private data'),/^Error: Invalid transcript line 1$/);
});
test('agenda is never speech or speaker identity',()=>{
  const r=review(line,'start,end,speaker,topic\n09:00,09:30,甲,决定取消会议','plan.csv');
  assert.equal(r.plannedOnly?.[0].topic,'决定取消会议');assert.equal(r.plannedOnly?.[0].startMin,540);
  assert.deepEqual(r.draft,review(line).draft);assert.equal(r.rows[0].speaker,'mic:#1');
  assert.throws(()=>review(line,'{bad','plan.json'));
});
test('only explicit consent and bounded local inputs',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'friday-import-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'test.jsonl');await writeFile(file,line);
  await assert.rejects(runImport([file]),/arguments/);
  await assert.rejects(runImport(['--consent',file,'--share']),/arguments/);
  assert.equal((await runImport(['--consent',file])).rows.length,1);
  await writeFile(file,Buffer.from([255]));await assert.rejects(runImport(['--consent',file]));
});
