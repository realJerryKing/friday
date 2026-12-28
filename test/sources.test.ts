import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseSources} from '../src/sources.ts';

const app = {pid:100, started:'134112345678901237', name:'合成会议.exe', active:false, ancestors:[50,12]};
test('sources: exact FILETIME, active first, nearest parent first, metadata allowlist',()=>{
  const child = {...app,pid:120,started:'134112345678901238',active:true,ancestors:[100,50,12]};
  assert.deepEqual(parseSources(JSON.stringify([{...app,title:'非公开标题'},child])),[child,app]);
  assert.deepEqual(parseSources('[]'),[]);
});

test('sources: fail closed on duplicate identities, unsafe names or malformed ancestry',()=>{
  for (const patch of [{pid:0},{pid:2147483648},{pid:1.5},{started:Number(app.started)},
    {started:'123'},{started:'012345678901234567'},{active:1},{name:'C:\\fake.exe'},
    {name:'a\nb'},{name:'a\u202eb'},{ancestors:null},{ancestors:[100]},{ancestors:[7,7]},
    {ancestors:[0]},{ancestors:['50']}]) {
    assert.throws(()=>parseSources(JSON.stringify([{...app,...patch}])),/信息无效/);
  }
  for (const text of ['{}','[null]',JSON.stringify([app,{...app,started:'134112345678901238'}]),'private'])
    assert.throws(()=>parseSources(text),{message:'音频会话信息无效，请刷新。'});
});
