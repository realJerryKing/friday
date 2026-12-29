import test from 'node:test';
import assert from 'node:assert/strict';
import {discussionClues} from '../src/facilitate.ts';

const check=(texts:string[],boundary=0)=>discussionClues(texts.map((text,i)=>({id:String(i+1),atMs:i,text})),'读研',boundary);
const pair=['如果想做科研，我建议读研。','如果想尽快就业，我不建议读研。'];
test('conditional contrast requires same target, distinct assumptions and opposed positions',()=>{
  assert.deepEqual(check(pair)[0].refs.map(r=>r.text),pair);
  for(const s of ['如果想做科研，我反对读研。','如果想就业，我不建议读研后创业。','如果想就业，我支持读研。','如果想就业，我反对读研吗？'])assert.deepEqual(check([pair[0],s]),[]);
});
test('repeat and branch cues preserve references but infer no resolution',()=>{
  const q=['请问，读研如何选方向？','读研可以考虑研究兴趣。','再问一次，读研如何选方向?','题外话，下次聊开源硬件。'];
  assert.deepEqual(check(q).map(c=>[c.kind,c.refs.map(r=>r.id)]),[['repeat',['1','3']],['branch',['4']]]);
  assert.deepEqual(check(['读研如何选择？','读研如何准备？','另外，读研要看成本。']),[]);
});
test('discussion clues stop at latest pause and 80-line limit',()=>{
  assert.deepEqual(check(pair,1),[]);
  assert.deepEqual(check([pair[0],...Array(79).fill('继续'),pair[1]]),[]);
  assert.deepEqual(check(pair,NaN),[]);
});
