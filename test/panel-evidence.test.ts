import test from 'node:test';
import assert from 'node:assert/strict';
import {evidence} from '../src/panel-evidence.ts';

const row = (id:number,text:string,atMs=id*1000)=>({id:String(id),speaker:'合成',text,atMs});
const none = new Set<string>();

test('recent uses latest speech, not insertion order or wall time; marked projects only selected rows',()=>{
  const rows = Object.freeze([row(1,'早',3423998),row(2,'新',3723999),row(3,'边界',3423999)]);
  assert.deepEqual(evidence(rows,none,[],{action:'recent'}).items.map(i=>i.id),['2','3']);
  assert.deepEqual(evidence(rows,none,[],{action:'recent',minutes:1}),{
    items:[{id:'2',time:'01:02:03',speaker:'合成',text:'新'}],truncated:false});
  assert.deepEqual(evidence(rows,new Set(['1','4']),[],{action:'marked'}).items.map(i=>i.id),['1']);
  assert.deepEqual(evidence([],none,[],{action:'recent',minutes:60}),{items:[],truncated:false});
});

test('search ranks bilingual evidence and preserves original spelling',()=>{
  const rows = [row(1,'芯片验证，F P G A timing'),row(2,'芯片'),row(3,'FPGA'),row(4,'其他')];
  const find = (query:string)=>evidence(rows,none,[],{action:'search',query});
  assert.equal(find('芯片 验证').items[0].id,'1');
  assert.equal(find('FPGA TIMING').items[0].text,rows[0].text);
  assert.deepEqual(find('GPU'),{items:[],truncated:false});
  assert.equal(find('芯片').items[0].id,'2');
});

test('questions limit history by insertion offset and respect pauses even after sorting',()=>{
  const rows = [row(1,'哪天开会？'),...Array.from({length:197},(_,i)=>row(i+2,'合成')),
    row(199,'预算多少？'),row(200,'预算是十元。',202000),row(201,'预算是五元。',201000)];
  const ask = (epochs:number[])=>evidence(rows,none,epochs,{action:'questions'});
  assert.deepEqual(ask([]).items.map(i=>[i.id,i.responseId]),[['199','201']]);
  assert.equal(ask([198,199]).items[0].responseId,undefined);
  assert.equal(ask([]).truncated,true);
});

test('result limits count, total text and individual UTF-16 lengths without splitting emoji',()=>{
  const rows = Array.from({length:12},(_,i)=>row(i,'甲'.repeat(500)));
  const read = (limit:number)=>evidence(rows,none,[],{action:'recent',limit});
  assert.equal(read(1).items.length,1);
  assert.equal(read(1).truncated,true);
  assert.equal(read(12).items.reduce((n,r)=>n+r.text.length,0),3000);
  assert.equal(read(12).truncated,true);
  const result = evidence([row(1,'甲'.repeat(499)+'😀')],none,[],{action:'recent'});
  assert.equal(result.items[0].text,'甲'.repeat(499));
  assert.equal(result.truncated,true);
});

test('reject malformed or out-of-scope parameters before looking at speech',()=>{
  for (const args of [{},{action:'rows'},{action:'recent',query:undefined},{action:'search'},
    {action:'search',query:' '},{action:'search',query:'甲'.repeat(101)},{action:'search',query:3},
    {action:'marked',minutes:1},{action:'questions',id:'1'},{action:'recent',offset:0},
    ...[0,61,1.1,'1',null].map(minutes=>({action:'recent',minutes})),
    ...[0,13,1.1,'1',undefined,NaN].map(limit=>({action:'marked',limit}))]) {
    assert.throws(()=>evidence([],none,[],args));
  }
});
