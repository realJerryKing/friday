import {discussion} from '../src/discussion.ts';
import {localQuery} from '../src/runtime.ts';
import assert from 'node:assert/strict';
const d=discussion('Friday');
const add=(i:number)=>d.accept({type:'speech',segment:`s${i}`,id:`s${i}`,revision:1,atMs:i*1000,speaker:'合成',text:['我负责整理设计资料','我反对这次延期','谁来验证 RISC-V？','本周 FPGA 验证工作进展顺利','讨论开源工程教育'][i%5]});
for(let i=0;i<14400;i++)add(i);
for(const query of ['/track','RISC V 验证']){
  const samples=[];
  for(let j=0;j<32;j++){
    add(14400+(query==='/track'?0:32)+j);
    const start=performance.now();
    const result=d.queryLocal(query);
    samples.push(performance.now()-start);
    if(j===0||j===31)assert.deepEqual(result,localQuery(d.snapshot(),query));
  }
  samples.sort((a,b)=>a-b);
  console.log({query,p50:samples[16],p95:samples[30]});
}
