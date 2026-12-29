import test from 'node:test';
import assert from 'node:assert/strict';
import {minutes} from '../src/panel-minutes.ts';

const row = (id:number,text:string,atMs=id*1000)=>({id:String(id),speaker:'合成',text,atMs});

test('retain original evidence, including a question with a possible reply',()=>{
  const rows = Object.freeze([row(1,'预算多少？'),row(2,'预算十元。'),row(3,'我们决定采用 A。'),
    row(4,'由小林负责整理材料。'),row(5,'我不同意这个方案。'),row(6,'我负责验收吗？')]);
  const expected = ['question','dispute','task','decision','question'].map((kind,i)=>{
    const {id,text} = rows[[5,4,3,2,0][i]];
    return {kind,id,text};
  });
  assert.deepEqual(minutes(rows,[]),expected);
  assert.deepEqual(minutes(rows,[1,3]),expected);
});

test('negations, hypotheticals and withdrawn assignments are not positive cues',()=>{
  const texts = ['还没有决定','我们尚未决定采用 A','决定权在甲方','如果我来整理材料',
    '不是由我负责','我不负责整理','不用我来跟进','没有待办：无需提交','我来自北京',
    '我不反对','没有人反对','不存在分歧','没有异议','我并非不同意','分歧已经解决',
    '我知道怎么做','我们决定采用 A。'+'甲'.repeat(250)+'但已撤回。'];
  assert.deepEqual(minutes(texts.map((text,i)=>row(i+1,text)),[]),[]);
  assert.deepEqual(minutes([],[]),[]);
});

test('latest eight per kind by speech time, not arrival order; UTF-16 safe excerpts',()=>{
  const texts = ['决议：通过','待办：整理','我反对','谁负责？'];
  const rows = Array.from({length:40},(_,i)=>row(i+1,texts[i%4],40000-i*1000));
  assert.deepEqual(minutes(rows,[12]).map(x=>x.id),rows.slice(0,32).map(r=>r.id));
  const prefix = '我负责'+'甲'.repeat(236);
  assert.deepEqual(minutes([row(1,prefix+'😀后文')],[]),[{kind:'task',id:'1',text:prefix}]);
});
