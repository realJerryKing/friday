import test from 'node:test';
import assert from 'node:assert/strict';
import {discussion} from '../src/discussion.ts';
import {localQuery} from '../src/runtime.ts';

test('incremental tracking and cached search match fresh snapshots after corrections, ties and pauses',()=>{
  const d=discussion('Friday');
  const check=()=>{
    for(const q of ['/track','RISC-V','RTL']){
      const result=d.queryLocal(q);
      assert.deepEqual(result,localQuery(d.snapshot(),q));
      if('openQuestions' in result)result.openQuestions.length=0;
    }
  };
  function add(n:number,rev:number,text:string,time:number){
    d.accept({type:'speech',speaker:'合成',id:`${n}:${rev}`,segment:`s${n}`,revision:rev,atMs:time,text});
  }
  for(let i=0;i<27;i++){
    add(i,1,['谁负责 RISC V？','我不同意','我来整理 RTL'][i%3],i%7);check();
  }
  d.boundary('pause',8);
  add(24,2,'普通发言',3);check();
  add(99,1,'谁来处理 RTL？',10);check();
  d.boundary('resume',12);
  add(27,1,'谁来验证 RTL？',12);check();
  add(27,2,'RISC-V 已完成',12);check();
  add(27,3,'我不同意',12);check();
});
