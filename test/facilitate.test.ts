import test from 'node:test';
import assert from 'node:assert/strict';
import {allocation,evidenceHits,planTopics,coverage,participation,candidates,nextCue} from '../src/facilitate.ts';
test('action candidates are bounded literal proposals, not inferred assignments',()=>{
  const rows=['我负责邀请嘉宾','会议决定采用甲方案','我来整理，但还没确定','我来吗？','我会取消预约','I will not send it','我们决定延期','待办：整理提纲'].map((text,i)=>({id:String(i+1),atMs:i,text}));
  assert.deepEqual(candidates(rows,[{rowId:'7'}]),[
    {rowId:'8',kind:'task',text:'待办：整理提纲'}, {rowId:'2',kind:'decision',text:'会议决定采用甲方案'}, {rowId:'1',kind:'task',text:'我负责邀请嘉宾'}]);
  const many=Array.from({length:200},(_,i)=>({id:String(i+10),text:'我来回顾',atMs:i}));
  assert.equal(candidates(many,[]).length,8);
  assert.deepEqual(candidates([...rows,...many],many.map(r=>({rowId:r.id}))),[]);
});
test('wrap-up outranks explicit history and invitation ignores unknown segments',()=>{
  const groups=[{alias:'甲',count:3},{alias:'乙',count:1},{alias:'',count:20}];
  assert.equal(nextCue(2,groups,1),'wrap');assert.equal(nextCue(4,groups,1),'follow');
  assert.equal(nextCue(null,groups,0),'invite');assert.equal(nextCue(null,groups.slice(1),0),'focus');
});
test('panel labels separate unknown turns and keep latest timestamp without mutating rows',()=>{
  const rows=[900,100,300].map((atMs,i)=>Object.freeze({atMs,id:String(i+1),text:'测试'}));
  const labels=new Map([['1','甲'],['2','甲'],['9','乙']]);
  assert.deepEqual(participation(rows,labels),[{alias:'甲',count:2,last:rows[0]},{alias:'',count:1,last:rows[2]}]);
  assert.equal(participation(rows,new Map())[0].count,3);
});
test('related concepts, negation, English boundaries and late cues',()=>{
  const rows=['没有讨论考研','如何读硕士？','读研','研究生','考研','我不同意考研','email'].map((text,i)=>({text,atMs:i,id:String(i)}));
  const r=coverage(rows,'读研');assert.equal(r.count,5);assert.equal(r.stage,'dispute');assert.equal(r.hits.at(-1)?.id,'5');
  assert.equal(coverage(rows,'人工智能').count,0);assert.equal(coverage(rows.slice(0,2),'考研').cue,'ask');
  assert.equal(coverage(rows.slice(2,5),'考研').stage,'initial');
});
test('redistribute whole minutes only among pending topics',()=>{
  assert.deepEqual(allocation([10,20,30],[true,false,false],15*60000),{left:45,shares:[0,18,27]});
  assert.deepEqual(allocation([10],[false],720000),{left:0,shares:[0]});
  assert.deepEqual(allocation([10],[true],0).shares,[0]);
  assert.equal(allocation([1,1,1],[false,false,false],60000).shares.reduce((a,b)=>a+b),2);
});
test('agenda import separates planned duration and literal evidence',()=>{
  const plan=planTopics('start,end,topic\n09:00,09:30,RTL','demo.csv');
  assert.deepEqual(plan,[{title:'RTL',budget:30}]);
  const rows=Array.from({length:5},(_,i)=>({id:String(i),text:'还没有讨论 rtl。',atMs:i}));
  assert.deepEqual(evidenceHits(rows,' RTL '),rows.slice(0,3));
  assert.deepEqual(evidenceHits(rows,' '),[]);
  assert.throws(()=>planTopics('','empty.txt'));
  assert.throws(()=>planTopics(JSON.stringify(Array(41).fill({topic:'Test'})),'large.json'));
});
