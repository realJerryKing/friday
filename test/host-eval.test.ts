import test from 'node:test';
import assert from 'node:assert/strict';
import {companion} from '../src/local-center.ts';

// Gold labels describe the visible state AFTER each event, not the model's internal state.
type Card={kind:string;ids:string[]};
type Step=[string,Card?];
type Scene=[string,...Step[]];
const card=(kind:string,...ids:number[])=>({kind,ids:ids.map(String)});
const q='读研值得吗？',again='值不值得读硕士？',job='求职如何准备？';
const hire='录用主要看项目经验',screen='初筛优先考虑院校';
const plans={
  hiring:{goal:'评价机制',topics:[{title:'招聘',budget:5}]},
  next:{goal:'评价机制',topics:[{title:'招聘',budget:3,done:true},{title:'读研',budget:2}]},
  closed:{goal:'评价机制',topics:[{title:'招聘',budget:5,done:true}]},
};
const contract:Scene[]=[
  ['quiet-close',['@plan:hiring'],['@177000'],[hire],[screen,card('criteria',1,2)],['@999',card('criteria',1,2)],['@1']],
  ['delayed-close',['@plan:hiring'],['@178000'],[hire],['@1000'],['@late-screen']],
  ['refocus',['@plan:hiring'],[hire],[screen,card('criteria',1,2)],['@plan:next'],[hire],[screen],[q],[again,card('repeat',5,6)],['更正，刚才说错了']],
  ['complete',['@plan:hiring'],[hire],[screen,card('criteria',1,2)],['@plan:closed'],[hire],[screen]],
  ['interleaved',[q],[job],['我建议考研'],['我认为求职要提前'],[again,card('basis',1,3,5)],['我补充一个例子']],
  ['dispute',[q],['我建议读研'],['我不同意读研'],[again,card('contrast',1,2,3,4)],['撤回刚才的判断']],
  ['dismiss',[hire],[screen,card('stages',1,2)],['@dismiss'],[q],[again]],
  ['pause',[q],[again,card('repeat',1,2)],['@pause'],['@resume'],[again]],
  ['expiry',[hire],[screen,card('stages',1,2)],['@44999',card('stages',1,2)],['@1'],['@15000'],[job],['找工作怎么准备？',card('repeat',3,4)],['@end']],
  ['premises',['如果想科研，我建议读研'],['如果想工作，我不建议读研',card('premise',1,2)],['这里的区别在于目标']],
  ['correction',[hire],['更正，刚才说错了'],[screen]],
  ['conditions',[q],['在职读研值得吗？'],['考研值得吗？']],
  ['answered',[q],['我建议读研'],['例如读研时可以做实验'],[again]],
  ['reported-screen',[hire],['据说初筛优先考虑院校']],
  ['quoted-screen',['「初筛优先考虑院校」'],[hire]],
  ['spoken-value',[q],['念硕士划算吗？',card('repeat',1,2)],['@dismiss']],
  ['adjacent',['念硕士到底划不划算？'],['我的建议是评估一下机会成本'],[q,card('basis',1,2,3)],['@pause']],
  ['competing',[job],[q],['我建议先算算时间成本'],[again,card('repeat',2,4)]],
  ['late',[q],['@15001'],['我建议先算算时间成本'],[again,card('repeat',1,3)]],
  ['interrupted',[q],['等一下'],['我建议先算算时间成本'],[again,card('repeat',1,4)]],
  ['quoted-cost',[q],['听说有人说我建议先算算时间成本'],[again,card('repeat',1,3)]],
  ['unrelated',[q],['我建议先调一下音量'],[again,card('repeat',1,3)]],
  ['qualified',[q],['在职念硕士到底划不划算？']],
];
// Keep difficult probes separate from release gates; never count an absent suggestion as a correct withdrawal.
const probes:Scene[]=[
  ['indirect',[q],['念硕士到底划不划算？',card('repeat',1,2)]],
  ['reported',['听说录用主要看项目经验'],[screen]],
  ['quotation',['“录用主要看项目经验”'],[screen]],
  ['different-detail',[q],['读研如何选择方向？'],['我建议读研选系统方向'],[again,card('repeat',1,4)]],
  ['implicit-reply',[q],['我建议先算算时间成本'],[again,card('basis',1,2,3)]],
  ['topic-return',[q],[job],['我反对读研'],[again,card('contrast',1,3,4)],['更正一下']],
];

function score(){
  const counts={offers:0,correct:0,missed:0,wrongKind:0,wrongRefs:0,waits:0,intrusions:0,
    holds:0,lost:0,withdrawals:0,stale:0,unobserved:0};
  const errors:string[]=[];
  function observe(id:string,expected?:Card,actual?:Card,previous?:Card,shown=false){
    const err=(k:'missed'|'wrongKind'|'wrongRefs'|'intrusions'|'lost'|'stale'|'unobserved')=>{
      counts[k]++;errors.push(`${id}:${k}`);
    };
    if(expected){
      const hold=previous?.ids.at(-1)===expected.ids.at(-1);
      if(hold)counts.holds++;else counts.offers++;
      if(!actual)return err(hold?'lost':'missed');
      const kind=actual.kind===expected.kind,refs=actual.ids.join(',')===expected.ids.join(',');
      if(!kind)err('wrongKind');if(!refs)err('wrongRefs');
      if(!hold&&kind&&refs)counts.correct++;
    }else if(previous){
      if(!shown)return err('unobserved');
      counts.withdrawals++;if(actual)err('stale');
    }else{counts.waits++;if(actual)err('intrusions');}
  }
  return {counts,errors,observe};
}

test('scoring rejects wrong provenance, missed, stale, spurious and prematurely lost cards',()=>{
  const s=score(),a=card('repeat',1,2),b=card('basis',1,3);
  s.observe('1',a,b);s.observe('2',a);s.observe('3',undefined,b,a,true);
  s.observe('4',undefined,b);s.observe('5',a,undefined,a,true);s.observe('6',undefined,undefined,a,false);
  assert.deepEqual(s.errors,['1:wrongKind','1:wrongRefs','2:missed','3:stale','4:intrusions','5:lost','6:unobserved']);
});

for(const [suite,scenes] of [['contract',contract],['probes',probes]] as const){
  test(`host-eval ${suite}`,async t=>{
    t.mock.timers.enable({apis:['Date'],now:1800000000000});
    const s=score();
    for(const [name,...steps] of scenes){
      type Deps=Parameters<typeof companion>[0];
      let emit!:Parameters<Deps['launch']>[1],exit!:()=>void;
      const center=companion({
        store:{load:()=>[],save(){},remove(){}},
        preflight:()=>({offlineRehearsalReady:true,hints:[]} as ReturnType<Deps['preflight']>),
        listSources:async()=>{throw Error('Unexpected device access');},
        launch(_,event,done){emit=event;exit=done;return {send(){},dispose(){}};}
      });
      const act=(action:string,args={})=>center.act({action,...args},new AbortController().signal);
      try{
        const {id}=await act('rehearse',{title:'合成',mic:false});
        emit({kind:'state',state:'streaming'});
        let previous:Card|undefined,actual:Card|undefined,version=0;
        const start=Date.now();
        for(const [i,[input,expected]] of steps.entries()){
          if(input.startsWith('@plan:')){
            if(!version)await act('persist',{id,enabled:true});
            await act('savePlan',{id,plan:{...plans[input.slice(6) as keyof typeof plans],version:++version}});
          }else if(input==='@late-screen')emit({kind:'upsert',row:{text:screen,speaker:'应用音频',atMs:179999}});
          else if(input==='@dismiss')await act('dismissPrompt',{id,through:actual?.ids.at(-1)});
          else if(input==='@end')exit();
          else if(input==='@pause'||input==='@resume')emit({kind:'state',state:input==='@pause'?'paused':'streaming'});
          else if(input.startsWith('@'))t.mock.timers.tick(Number(input.slice(1)));
          else{
            t.mock.timers.tick(1000);
            emit({kind:'upsert',row:{text:input,speaker:'应用音频',atMs:Date.now()-start}});
          }
          const m=(await act('status')).meetings![0];assert.equal(m.reads,0);
          if(suite==='contract'){
            assert.equal(!!m.response?.inferred,name==='adjacent'&&i===1,name);
            assert.equal(!!m.prompt?.inferred,name==='adjacent'&&i===2,name);
          }
          s.observe(`${name}/${i+1}`,expected,m.prompt,previous,!!actual);
          previous=expected;actual=m.prompt;
        }
      }finally{center.dispose();}
    }
    t.diagnostic(JSON.stringify({suite,scenes:scenes.length,...s.counts,errors:s.errors}));
    if(suite==='contract')assert.deepEqual(s.errors,[]);
  });
}
