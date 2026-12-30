import assert from 'node:assert/strict';
import test from 'node:test';
import {companion,PanelError} from '../src/local-center.ts';
import type {Source} from '../src/sources.ts';

type Deps=Parameters<typeof companion>[0];
type Start=Parameters<Deps['launch']>[0];
type Event=Parameters<Deps['launch']>[1];

function fixture(store?:Deps['store']){
  const targets:Source[]=[11,12,21,31,41].map(pid=>({pid,name:`应用${pid}`,started:`1300000000000000${pid}`,
    active:true,ancestors:pid===12?[11]:[]}));
  const workers:{start:Start;event:Event;exit:()=>void;commands:string[];disposed:number}[]=[];
  const flags={windowsCaptureReady:true,windowsLocalReady:true,offlineRehearsalReady:true,failLaunch:false};
  const center=companion({
    podcastRoot:()=>'/synthetic',
    store,
    preflight:()=>({...flags,hints:[]} as ReturnType<Deps['preflight']>),
    listSources:async()=>structuredClone(targets),
    launch(start,event,exit){
      if(flags.failLaunch)throw Error('private launch detail');
      const worker={start,event,exit,commands:[] as string[],disposed:0};
      workers.push(worker);
      return {send(command){worker.commands.push(command);},dispose(){worker.disposed++;}};
    }
  });
  const act=(action:string,args:Record<string,unknown>={},signal=new AbortController().signal)=>center.act({action,...args},signal);
  const sources=async()=>(await act('sources')).sources!;
  const status=async()=>(await act('status')).meetings!;
  const rows=async(id:string,offset=0)=>act('rows',{id,offset});
  const start=async(sourceId:string,mic=false)=>(await act('start',{title:'合成会议',mic,sourceId,consent:true})).id!;
  return {act,sources,status,rows,start,targets,workers,flags,dispose:center.dispose,query:center.query};
}

const speech=(text:string,speaker='应用音频',atMs=0)=>({kind:'upsert',row:{text,speaker,atMs}});

test('podcast authorization is purpose-specific, single-use and independent of the ASR model',async t=>{
  const f=fixture();t.after(f.dispose);
  const sourceId=(await f.act('podcastSources')).sources![0].id;
  await assert.rejects(f.start(sourceId,true));
  const args={sourceId,mic:true,recordConsent:true};
  await assert.rejects(f.act('podcastStart',{...args,sourceId:(await f.sources())[0].id}));
  await assert.rejects(f.act('podcastStart',{...args,recordConsent:false}));
  await assert.rejects(f.act('podcastStart',{...args,mic:false}));
  await assert.rejects(f.act('podcastStart',{...args,parent:'other'}));
  f.flags.windowsLocalReady=false;
  assert.equal((await f.act('podcastSources')).ready,true);
  await f.act('podcastStart',args);assert.equal(f.workers.length,1);
  await assert.rejects(f.act('podcastStart',args));
  assert.equal(f.workers[0].start.type,'podcast');assert.deepEqual(await f.status(),[]);
});

test('transcription interruption cannot stop recording, pause and stop require worker acknowledgement',async t=>{
  const f=fixture();t.after(f.dispose);
  await f.start((await f.sources())[0].id,true);
  const start=async()=>f.act('podcastStart',{sourceId:(await f.act('podcastSources')).sources![0].id,mic:true,recordConsent:true});
  const {id}=await start();const [asr,rec]=f.workers;
  const status=async()=>(await f.act('status')).podcast!;
  rec.event({kind:'recording',state:'recording',durationMs:20,pcm:'private'});
  asr.event({kind:'end',outcome:'interrupted'});asr.exit();
  assert.deepEqual(rec.commands,[]);assert.equal((await status()).state,'recording');
  assert(!JSON.stringify(await status()).includes('private'));
  await assert.rejects(f.act('podcastStop',{id:'stale'}));
  await f.act('podcastPause',{id});rec.event({kind:'recording',state:'recording'});
  assert.equal((await status()).state,'pausing');
  await assert.rejects(f.act('podcastResume',{id}));
  rec.event({kind:'recording',state:'paused'});await f.act('podcastResume',{id});
  await f.act('podcastStop',{id});rec.event({kind:'end',outcome:'stopped',durationMs:1000});
  assert.equal((await status()).state,'stopping');await assert.rejects(start());
  rec.exit();assert.equal((await status()).state,'stopped');
  assert.deepEqual(rec.commands,['pause','resume','stop']);
  await start();await assert.rejects(f.act('podcastStop',{id}));
});

test('recording fails closed on changed target and serializes concurrent launches',async t=>{
  const f=fixture();t.after(f.dispose);
  const choose=async()=>({sourceId:(await f.act('podcastSources')).sources![0].id,mic:true,recordConsent:true});
  const args=await choose();f.targets[0].started='130000000000000099';
  await assert.rejects(f.act('podcastStart',args));
  const a=await choose(),b=await choose();
  const results=await Promise.allSettled([f.act('podcastStart',a),f.act('podcastStart',b)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(f.workers.length,1);
  await assert.rejects(f.start((await f.sources())[2].id,true));
  f.workers[0].exit();assert.equal((await f.act('status')).podcast!.state,'interrupted');
});

test('actions: validate source and dates; guard version, isolate task details and support undo',async t=>{
  const f=fixture();t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  f.workers[0].event(speech('整理方案'));f.workers[0].exit();
  const task={kind:'task',text:'私有条目',owner:'甲',due:'2028-02-29',rowId:'1',done:false};
  const write=(item:unknown,version='',key:string|null=null)=>f.act('editAction',{id,item,version,key});
  for(const invalid of [{rowId:'2'},{rowId:'01'},{due:'2027-02-29'},{kind:'decision'},{text:' '},{owner:'\n'},{done:1},{extra:1}])
    await assert.rejects(write({...task,...invalid}),PanelError);
  await write(task);await assert.rejects(write(task),PanelError);
  assert.doesNotMatch(JSON.stringify([await f.status(),await f.rows(id!)]),/私有条目/);
  const read=()=>f.act('readActions',{id});
  const first=await read(),key=first.items[0].key;
  for(const done of [true,false]){
    await write({...task,done},(await read()).version,key);
    assert.equal((await f.status())[0].openTasks,done?0:1);
  }
  await write(null,(await read()).version,key);assert.deepEqual((await read()).items,[]);
});

test('decisions persist by opt-in only; storage failure rolls back and forgetting removes items',async t=>{
  let disk:unknown,broken=false;
  const store={load:()=>disk?[disk]:[],save(value:unknown){if(broken)throw Error();disk=structuredClone(value);},remove(){disk=undefined;}};
  const f=fixture(store);t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  f.workers[0].event(speech('保留方案'));f.workers[0].exit();
  const item={kind:'decision',text:'通过',owner:'',due:'',rowId:'1',done:false};
  await f.act('editAction',{id,item,version:'',key:null});assert.equal(disk,undefined);
  await f.act('persist',{id,enabled:true});
  const g=fixture(store);t.after(g.dispose);
  const read=()=>g.act('readActions',{id});const {items,version}=await read();
  assert.equal(items[0].text,'通过');broken=true;
  await assert.rejects(g.act('editAction',{id,item:null,key:items[0].key,version}));
  assert.deepEqual((await read()).items,items);
  await g.act('persist',{id,enabled:false});assert.deepEqual((await read()).items,[]);assert.equal(disk,undefined);
});

test('private live prompt retracts, expires, respects pauses, and does not grant access',async t=>{
  t.mock.timers.enable({apis:['Date'],now:100000});
  const f=fixture();t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  const emit=f.workers[0].event,state=(state:string)=>emit({kind:'state',state});
  const first=()=>emit(speech('录用主要看项目经验')),second=()=>emit(speech('初筛优先考虑院校'));
  const view=async()=>(await f.status())[0];
  state('streaming');first();state('paused');state('streaming');second();
  assert.equal((await view()).prompt,undefined);first();
  const info=await view();assert.deepEqual(info.prompt?.ids,['2','3']);assert.equal(info.reads,0);
  assert.doesNotMatch(JSON.stringify(info),/项目经验|院校/);
  emit(speech('这是两个阶段，面试才看项目'));assert.equal((await view()).prompt,undefined);
  first();second();assert.equal((await view()).prompt,undefined);
  t.mock.timers.tick(60000);first();second();assert.equal((await view()).prompt?.kind,'stages');
  await assert.rejects(f.act('dismissPrompt',{id,through:'3'}));
  await f.act('dismissPrompt',{id,through:'8'});assert.equal((await view()).prompt,undefined);
  t.mock.timers.tick(60000);first();second();assert.ok((await view()).prompt);
  t.mock.timers.tick(45000);assert.equal((await view()).prompt,undefined);
});

test('score host decisions after every synthetic utterance through companion status',async t=>{
  const score={opportunities:0,correct:0,waits:0,intrusions:0,withdrawals:0,stale:0,wrongRefs:0};
  for(const [goal,title,expected,atMs=1000,done=false] of [
    ['学生成长','招聘','practice'],['评价机制','招聘','criteria'],['校企合作','招聘','partnership'],
    ['招聘公平与校企合作','招聘','stages'],['评价机制','读研',null],['学生成长','招聘',null,180000],
    ['校企合作','招聘',null,1000,true],['职业探索','招聘','stages'],
  ] as const){
    const f=fixture({load:()=>[],save(){},remove(){}});t.after(f.dispose);
    const {id}=await f.act('rehearse',{title:'合成',mic:false});
    const emit=f.workers[0].event;
    emit({kind:'state',state:'streaming'});
    await f.act('persist',{id,enabled:true});
    const plan={goal,topics:[{title,budget:5,done}],version:1};
    await f.act('savePlan',{id,plan});
    const lines=['录用主要看项目经验','初筛优先考虑院校','这是两个阶段，我解释一下'];
    for(const [i,line] of lines.entries()){
      emit(speech(line,'应用音频',i?atMs+i-1:0));
      const [status]=await f.status();assert.equal(status.reads,0);
      const p=status.prompt;
      if(i===1&&expected){
        score.opportunities++;if(p?.kind===expected)score.correct++;
        if(p?.ids.join(',')!=='1,2')score.wrongRefs++;
      }else if(i===2&&expected){score.withdrawals++;if(p)score.stale++;}
      else {score.waits++;if(p)score.intrusions++;}
    }
    await f.act('savePlan',{id,plan:{...plan,version:2,goal:'评价机制',topics:[{title:'招聘',budget:15}]}});
    emit(speech(lines[0],'应用音频',atMs+2));emit(speech(lines[1],'应用音频',atMs+3));
    assert.equal((await f.status())[0].prompt?.kind,'criteria');
    await f.act('savePlan',{id,plan:{...plan,version:3}});
    assert.equal((await f.status())[0].prompt,undefined);
  }
  t.diagnostic(JSON.stringify(score));
  assert.deepEqual(score,{opportunities:5,correct:5,waits:14,intrusions:0,withdrawals:5,stale:0,wrongRefs:0});
});

test('return to a discussion: only explicit, current, uncorrected evidence is reusable',async t=>{
  const cases=[
    ['录用主要看项目经验','回到刚才，初筛优先考虑院校','stages'],
    ['读研如何选方向？','回到刚才，读研如何选方向？','repeat'],
    ['如果想科研，我建议读研','回到刚才，如果想工作，我不建议读研','premise'],
    ['录用主要看项目经验','初筛优先考虑院校',null],
    ['录用主要看项目经验','回到刚才，初筛优先考虑院校',null,'刚才的判断有误'],
    ['录用主要看项目经验','回到刚才，初筛优先考虑院校',null,'现在录用不再看项目经验'],
    ['录用主要看项目经验','回到刚才，初筛优先考虑院校',null,'下一题'],
    ['录用主要看项目经验','回到刚才，初筛优先考虑院校',null,'暂停'],
    ['读研如何选方向？','回到刚才，读研如何选方向？',null,'过期'],
    ['读研如何选方向？','回到刚才，读研如何选方向？',null,'读研如何选导师？'],
  ] as const;
  for(const [first,second,expected,boundary] of cases){
    const f=fixture();t.after(f.dispose);await f.act('rehearse',{title:'合成',mic:false});
    const emit=f.workers[0].event;
    emit({kind:'state',state:'streaming'});emit(speech(first));
    if(boundary==='暂停'){emit({kind:'state',state:'paused'});emit({kind:'state',state:'streaming'});}
    for(let i=1;i<=40;i++)emit(speech(i===2&&boundary?boundary:'接下来介绍一些数据','应用音频',i*5000));
    assert.equal((await f.status())[0].prompt,undefined);
    emit(speech(second,'应用音频',boundary==='过期'?600001:210000));
    const [m]=await f.status();assert.equal(m.prompt?.kind??null,expected,boundary??second);
    if(expected)assert.deepEqual(m.prompt?.ids,['1','42']);
    emit(speech('我收回上面的说法','应用音频',610000));assert.equal((await f.status())[0].prompt,undefined);
  }
});

test('interleaved questions: route distinct subjects and restrict paraphrases',async t=>{
  const grad='读研值得吗？',job='找工作如何准备？';
  const cases:[string[],string,string][]=[
    [[grad,job,'我建议读研','我认为求职要提前','值不值得读硕士？'],'basis','1,3,5'],
    [[grad,job,'我建议读研','我认为求职要提前','求职怎么准备？'],'basis','2,4,5'],
    [[grad,job,'我反对读研','读研究生是否值得？'],'contrast','1,3,4'],
    [[grad,job,'例如读研时可以做实验','读硕士值得吗？'],'',''],
    [['读研如何选方向？',job,'读硕士怎么选择方向？'],'repeat','1,3'],
    [[grad,job,'我建议读研或求职','读研值不值得？'],'repeat','1,4'],
    [[grad,job,'更正，刚才说错了','读研值不值得？'],'',''],
    [[grad,'在职读研值得吗？'],'',''],[[grad,'读研不值得吗？'],'',''],
    [[grad,'考研值得吗？'],'',''],[[grad,'读研怎么选方向？'],'',''],
    [[grad,'“读硕士值得吗？”'],'',''],
  ];
  for(const [lines,kind,refs] of cases){
    const f=fixture();t.after(f.dispose);
    await f.act('rehearse',{title:'合成',mic:false});const emit=f.workers[0].event;
    emit({kind:'state',state:'streaming'});
    for(const [i,text] of lines.entries()){
      emit(speech(text));const m=(await f.status())[0];assert.equal(m.reads,0);
      assert.equal(m.prompt?.kind??'',i===lines.length-1?kind:'',lines.join());
      assert.equal(m.prompt?.ids.join(',')??'',i===lines.length-1?refs:'',lines.join());
    }
    emit(speech('撤回前面的说法'));const m=(await f.status())[0];
    assert.equal(m.prompt,undefined);assert.equal(m.response,undefined);
  }
});

test('response decisions: score waiting, evidence, disagreement and withdrawal on repeated questions',async t=>{
  const cases:[string[],string,string][]=[
    [[], 'repeat','1,2'],
    [['我建议读研'],'basis','1,2,3'],
    [['我建议读研','我不同意考研'],'contrast','1,2,3,4'],
    [['我反对读研'],'contrast','1,2,3'],
    [['我建议读研','例如读研时可以参加实验室项目'],'',''],
    [['我建议读研','例如读研时可以参加实验室项目','找工作如何准备？'],'',''],
    [['我建议读研','这回答了我的问题'],'',''],
    [['我建议读研','更正，刚才说错了'],'',''],
    [['我建议读研','下一题'],'',''],
    [['我建议读研','因为读研可以做研究'],'',''],
  ];
  for(const [middle,kind,ids] of cases){
    const f=fixture();t.after(f.dispose);
    const {id}=await f.act('rehearse',{title:'合成',mic:false});
    const emit=f.workers[0].event,view=async()=>(await f.status())[0].prompt;
    emit({kind:'state',state:'streaming'});
    for(const text of ['读研值得吗？',...middle]){emit(speech(text));assert.equal(await view(),undefined);}
    emit(speech('再问一次，读研值得吗？'));
    const cue=await view();assert.equal(cue?.kind??'',kind,middle.join());assert.equal(cue?.ids.join(',')??'',ids);
    if(kind==='contrast'){
      await assert.rejects(f.act('dismissPrompt',{id,through:'2'}));
      await f.act('dismissPrompt',{id,through:cue!.ids.at(-1)});
    }else emit(speech('我补充一个例子'));
    assert.equal(await view(),undefined);
  }
});

test('response trail scores synthetic turns without claiming resolution or exposing text',async t=>{
  const f=fixture();t.after(f.dispose);
  await f.act('rehearse',{title:'合成',mic:false});
  const emit=f.workers[0].event;
  emit({kind:'state',state:'streaming'});
  const steps=[
    ['读研值得吗？','asked','1'],['这回答了我的问题','asked','1'],['我建议先找工作','asked','1'],
    ['我建议考研','reply','1,4'],['我支持读研，因为可以做研究','supported','1,4,5'],
    ['谢谢，这回答了我的问题','acknowledged','1,4,5,6'],['我不同意读研','disputed','1,4,5,6,7'],
    ['这个问题解决了','disputed','1,4,5,6,7'],['更正一下，刚才说错了','',''],
    ['如何选择读研方向？','asked','10'],['我建议读研','reply','10,11'],['投影开了','reply','10,11'],
    ['这个问题解决了','reply','10,11'],['如何找工作？','asked','14'],['我认为读研更好','asked','14'],
    ['换个话题','',''],['读研需要什么？','asked','17']
  ];
  for(const [text,phase,ids] of steps){
    emit(speech(text));const m=(await f.status())[0];
    assert.equal(m.response?.phase??'',phase,text);assert.equal(m.response?.ids.join(',')??'',ids,text);
    assert.equal(m.reads,0);assert(!JSON.stringify(m).includes(text));
  }
  emit({kind:'state',state:'paused'});emit({kind:'state',state:'streaming'});
  emit(speech('我建议读研'));assert.equal((await f.status())[0].response,undefined);
});

test('same-state replacement between polls hides the previous card even with identical evidence and expiry',async t=>{
  const {currentBrief}=await import('../src/brief-view.ts');
  const f=fixture({load:()=>[],save(){},remove(){}});t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  const binding={id,sessionId:'test'},emit=f.workers[0].event;
  const ask=(action:string,params={})=>f.query('test',{action,...params},new AbortController().signal);
  const state=async()=>(await f.status())[0];
  emit({kind:'state',state:'streaming'});emit(speech('我建议读研'));
  await f.act('bind',binding);await f.act('persist',{id,enabled:true});
  await f.act('savePlan',{id,plan:{goal:'测试',topics:[{title:'读研',budget:5}],version:1}});
  await f.act('permission',{...binding,enabled:true});
  async function replace(question:string){
    await f.act('authorizeTopic',{...binding,version:1,topic:0});
    const {ticket}=ask('strategy');
    ask('suggest',{ticket,finding:'需核对背景',question,quotes:[{id:'1',text:'我建议读研'}]});
    return (await f.act('strategyView',binding)).view;
  }
  const old=await replace('前提是什么？'),before=await state();
  assert.equal(currentBrief(before,old,Date.now()),old);
  await f.act('strategyFeedback',{...binding,ticket:old.ticket,feedback:'clear'});
  const next=await replace('能举例吗？'),after=await state();
  assert.equal(before.briefState,after.briefState);assert.notEqual(before.briefRevision,after.briefRevision);
  assert(!JSON.stringify(after).includes(next.ticket));
  assert.equal(currentBrief(after,{...old,expires:next.expires},Date.now()),null);
  assert.equal(currentBrief(after,next,next.expires),null);
  assert.equal(currentBrief(after,next,Date.now()),next);
  await assert.rejects(f.act('strategyFeedback',{...binding,ticket:old.ticket,feedback:'used'}));
  const used=await f.act('strategyFeedback',{...binding,ticket:next.ticket,feedback:'used'});
  assert.equal(currentBrief(await state(),next,Date.now()),null);
  assert.equal(currentBrief(await state(),used.view,Date.now()),used.view);
  assert.equal((await state()).reads,2);
});

test('new evidence invalidates pending, in-flight and visible cards without granting another read',async t=>{
  const f=fixture({load:()=>[],save(){},remove(){}});t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  const binding={id,sessionId:'test'},emit=f.workers[0].event;
  const allow=()=>f.act('authorizeTopic',{...binding,version:1,topic:0});
  const ask=(action:string,params={})=>f.query('test',{action,...params},new AbortController().signal);
  const state=async()=>(await f.status())[0];
  emit({kind:'state',state:'streaming'});emit(speech('我建议读研'));
  await f.act('bind',binding);await f.act('persist',{id,enabled:true});
  await f.act('savePlan',{id,plan:{goal:'测试',topics:[{title:'读研',budget:5}],version:1}});
  await f.act('permission',{...binding,enabled:true});await allow();
  emit(speech('更正一下，刚才说错了'));assert.throws(()=>ask('strategy'));
  assert.equal((await state()).reads,0);assert.equal((await state()).briefState,'outdated');
  await allow();const packet=ask('strategy');
  const card={ticket:packet.ticket,finding:'观点可能有变',question:'前提是什么？',quotes:[{id:'1',text:'我建议读研'}]};
  emit(speech('我不建议考研'));assert.throws(()=>ask('suggest',card));assert.throws(()=>ask('strategy'));
  assert.equal((await state()).reads,1);
  await allow();const fresh=ask('strategy');assert.notEqual(fresh.ticket,packet.ticket);
  assert.throws(()=>ask('suggest',card));ask('suggest',{...card,ticket:fresh.ticket});
  emit(speech('投影仪已打开'));assert.equal((await state()).briefState,'ready');
  emit(speech('读研需要考虑机会成本'));assert.equal((await state()).briefState,'outdated');
  assert.equal((await f.act('strategyView',binding)).view,null);
  await assert.rejects(f.act('strategyFeedback',{...binding,ticket:fresh.ticket,feedback:'used'}));
  assert.equal((await state()).reads,2);assert.throws(()=>ask('strategy'));
});

test('one active follow-up per evidence set, including delayed returns and implicit answers',async t=>{
  for(const mode of ['pending','inflight','visible','dismissed','correction','answered','different','before-repeat','after-repeat']){
    const f=fixture({load:()=>[],save(){},remove(){}});t.after(f.dispose);
    const {id}=await f.act('rehearse',{title:'合成',mic:false});
    const binding={id,sessionId:'test'},emit=f.workers[0].event;
    const ask=(action:string,params={})=>f.query('test',{action,...params},new AbortController().signal);
    const state=async()=>(await f.status())[0];
    emit({kind:'state',state:'streaming'});
    await f.act('bind',binding);await f.act('persist',{id,enabled:true});
    await f.act('savePlan',{id,plan:{goal:'明确方向',topics:[{title:'读研',budget:10}],version:1}});
    await f.act('permission',{...binding,enabled:true});
    emit(speech('读研值得吗？','应用音频',100));
    if(mode!=='pending'&&mode!=='inflight'&&!mode.endsWith('-repeat'))emit(speech('值不值得读硕士？','应用音频',200));
    await f.act('authorizeTopic',{...binding,version:1,topic:0});
    const change=()=>emit(speech(mode==='correction'?'刚才的判断作废':mode==='answered'?'这回答了我的问题':'我建议先算算时间成本','应用音频',300));
    if(mode==='pending'){
      change();assert.equal((await state()).briefState,'outdated');assert.throws(()=>ask('strategy'));assert.equal((await state()).reads,0);continue;
    }
    const {ticket}=ask('strategy');
    const submit=()=>ask('suggest',{ticket,finding:'两次问法相近',question:'能否举例？',quotes:[{id:'1',text:'读研值得吗'}]});
    if(mode==='inflight'){
      change();assert.throws(submit);assert.equal((await state()).briefState,'outdated');continue;
    }
    if(mode.endsWith('-repeat')){
      if(mode==='before-repeat')submit();
      emit(speech('值不值得读硕士？','应用音频',200));
      assert.equal((await state()).briefState,'outdated');assert.throws(submit);
      assert.deepEqual((await state()).prompt?.ids,['1','2']);assert.equal((await state()).reads,1);continue;
    }
    assert.deepEqual((await state()).prompt?.ids,['1','2']);
    submit();assert.equal((await state()).prompt,undefined);
    if(mode==='dismissed')await f.act('strategyFeedback',{...binding,ticket,feedback:'clear'});
    else if(mode==='different'){
      emit(speech('投影仪正常','应用音频',300));assert.equal((await state()).briefState,'ready');continue;
    }else{change();assert.equal((await state()).briefState,'outdated',mode);}
    assert.equal((await f.act('strategyView',binding)).view,null);
    assert.equal((await state()).prompt,undefined);assert.equal((await state()).reads,1);
  }
});

test('prepared reasoning survives window rollover after consent and excludes pre-pause lines',async t=>{
  const f=fixture({load:()=>[],save(){},remove(){}});t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  const binding={id,sessionId:'test'},emit=f.workers[0].event;
  emit(speech('读研如何选择？'));emit({kind:'state',state:'paused'});emit({kind:'state',state:'streaming'});
  for(const text of ['我支持读研','我不建议读研','读研例如有实验条件','更正，读研补贴有条件',...Array(12).fill('其他内容')])emit(speech(text));
  await f.act('bind',binding);await f.act('persist',{id,enabled:true});
  await f.act('savePlan',{id,plan:{goal:'测试',topics:[{title:'读研',budget:5}],version:1}});
  await f.act('permission',{...binding,enabled:true});await f.act('authorizeTopic',{...binding,version:1,topic:0});
  assert.equal((await f.status())[0].reads,0);
  for(let i=0;i<205;i++)emit(speech('读研如何选择新的方向？'));
  const p=f.query('test',{action:'strategy'},new AbortController().signal);
  assert.deepEqual([...p.related].sort(),['2','3','4','5']);assert.ok(p.items.length<=8);
  assert.match(p.guidance,/#5:revision/);assert.match(p.guidance,/#3:counter/);
  assert.ok(p.items.every(r=>Number(r.id)>1&&Number(r.id)<=17));
});

test('one-shot strategy: opt-in goal, cited answer, owner feedback, invalidation and no archive leak',async t=>{
  const disk=new Map();
  const f=fixture({load:()=>[],save:v=>disk.set(v.id,structuredClone(v)),remove:id=>disk.delete(id)});
  t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  const event=f.workers[0].event,sessionId='chat',binding={id,sessionId};
  const ask=(action:string,params={},sid=sessionId)=>f.query(sid,{action,...params},new AbortController().signal);
  const authorize=()=>f.act('authorizeTopic',{...binding,version:1,topic:0});
  event(speech('暂停前禁止引用'));event({kind:'state',state:'paused'});event({kind:'state',state:'streaming'});
  event(speech('考研值得吗？'));event(speech('我比较看重科研体验。'));
  await f.act('bind',binding);await f.act('persist',{id,enabled:true});
  const plan={goal:'明确路径',topics:[{title:'读研',budget:10},{title:'私有议题',budget:5}],version:1};
  await f.act('savePlan',{id,plan});await assert.rejects(authorize(),PanelError);
  await f.act('permission',{...binding,enabled:true});assert.throws(()=>ask('strategy'));
  await authorize();assert.throws(()=>ask('strategy',{},'other'));assert.throws(()=>ask('strategy',{limit:1}));
  event(speech('快照之后'));const packet=ask('strategy');
  assert.equal(packet.goal,plan.goal);assert.deepEqual(packet.related,['2']);assert.ok(packet.truncated&&packet.hasPauses);
  assert.doesNotMatch(JSON.stringify(packet),/私有议题|快照之后|暂停前/);
  assert.throws(()=>ask('strategy'));const {ticket}=packet;
  const card={ticket,finding:'偏重科研',question:'如何获得科研体验？',quotes:[{id:'3',text:'看重科研体验'}]};
  packet.items.find(r=>r.id==='3').text='虚构证据';
  for(const quotes of [[],[...card.quotes,...card.quotes],[{id:'1',text:'暂停前禁止引用'}],[{id:'3',text:'虚构证据'}]])assert.throws(()=>ask('suggest',{...card,quotes}));
  assert.equal(ask('suggest',card).newLines,1);assert.throws(()=>ask('suggest',card));
  const feedback={...binding,ticket,feedback:'used'};
  assert.throws(()=>ask('strategyFeedback',feedback));
  assert.equal((await f.act('strategyFeedback',feedback)).view.card.feedback,'used');
  assert.doesNotMatch(JSON.stringify([await f.status(),disk.get(id)]),/偏重科研|如何获得科研体验/);
  await assert.rejects(authorize());
  await f.act('strategyFeedback',{...feedback,feedback:'clear'});
  await authorize();await assert.rejects(f.act('strategyFeedback',feedback));
  const stale=ask('strategy');await f.act('savePlan',{id,plan:{...plan,version:2}});
  assert.throws(()=>ask('suggest',{...card,ticket:stale.ticket}));
  assert.equal((await f.act('strategyView',binding)).view,null);
  t.mock.timers.enable({apis:['Date'],now:10000});
  const regrant=()=>f.act('authorizeTopic',{...binding,version:2,topic:0});
  await regrant();const old=ask('strategy');t.mock.timers.tick(300000);
  assert.throws(()=>ask('suggest',{...card,ticket:old.ticket}));
  await regrant();event({kind:'state',state:'paused'});event({kind:'state',state:'streaming'});
  assert.throws(()=>ask('strategy'));await assert.rejects(regrant());
});

test('damaged archive stays untouched and does not prevent in-memory controls',async()=>{
  const f=fixture({load:()=>[{id:'broken'}],save(){assert.fail()},remove(){assert.fail()}});
  assert.equal((await f.act('status')).archiveError,true);
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  await assert.rejects(f.act('persist',{id,enabled:true}),PanelError);
  await f.act('stop',{id});assert.deepEqual(f.workers[0].commands,['stop']);f.dispose();
});

test('plans require opt-in, resist stale edits and stay out of global status and evidence',async()=>{
  const disk=new Map();
  const store={load:()=>structuredClone([...disk.values()]),save:v=>disk.set(v.id,structuredClone(v)),remove:id=>disk.delete(id)};
  const f=fixture(store),{id}=await f.act('rehearse',{title:'合成',mic:false});
  const plan={version:1,goal:'private goal',topics:[{title:'test',budget:10,done:true}]};
  await assert.rejects(f.act('savePlan',{id,plan}),PanelError);
  await f.act('persist',{id,enabled:true});await f.act('savePlan',{id,plan});
  await assert.rejects(f.act('savePlan',{id,plan}),PanelError);
  await assert.rejects(f.act('savePlan',{id,plan:{...plan,version:2,topics:[null]}}),PanelError);
  assert.ok(!JSON.stringify(await f.status()).includes(plan.goal));f.dispose();
  const g=fixture(store);assert.equal((await g.act('readPlan',{id})).plan.goal,plan.goal);
  await g.act('persist',{id,enabled:false});assert.equal((await g.act('readPlan',{id})).plan,null);g.dispose();
});

test('restart preserves only opted-in rows, marks, binding and usage, never access or workers',async()=>{
  const disk=new Map();
  const store={load:()=>structuredClone([...disk.values()]),save:v=>disk.set(v.id,structuredClone(v)),remove:id=>disk.delete(id)};
  const f=fixture(store),signal=new AbortController().signal;
  const {id}=await f.act('rehearse',{title:'合成',mic:false});
  const binding={id,sessionId:'A'};
  await f.act('bind',binding);await f.act('permission',{...binding,enabled:true});
  f.workers[0].event(speech('决定采用方案甲。'));assert.equal(disk.size,0);
  await f.act('persist',{id,enabled:true});await f.act('bookmark',{id,rowId:'1'});
  f.query('A',{action:'recent'},signal);
  f.workers[0].event(speech('新内容','应用音频',3000));f.dispose();
  const g=fixture(store),[m]=await g.status();
  assert.equal(m.state,'interrupted');assert.equal(m.count,2);assert.equal(m.sessionId,'A');assert.equal(m.reads,1);
  assert.equal(m.markCount,1);assert.equal(m.granted,false);assert.equal(g.workers.length,0);
  assert.throws(()=>g.query('A',{action:'recent'},signal));
  assert.ok(!('granted' in disk.get(id)));assert.ok(!('target' in disk.get(id)));
  await g.act('persist',{id,enabled:false});assert.equal(disk.size,0);assert.equal((await g.rows(id)).rows.length,2);
  g.dispose();assert.equal(disk.size,0);
});

test('follow-up reads only selected saved open tasks and starred questions; stale snapshots fail',async t=>{
  const f=fixture({load:()=>[],save(){},remove(){}});t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'之前',mic:false});
  for(const text of ['如何测试？','不要展示','未标记问题？'])f.workers[0].event(speech(text));
  f.workers[0].exit();
  const current=await f.act('rehearse',{title:'现在',mic:false});
  const read=(version:string)=>f.act('followUp',{id:current.id,historyId:id,version,markVersion:2});
  for(const rowId of ['1','2'])await f.act('bookmark',{id,rowId});
  let version='';
  for(const done of [true,false]){
    await f.act('editAction',{id,key:null,version,item:{kind:'task',text:done?'已完成':'待核对',rowId:'2',done,due:'',owner:''}});
    version=(await f.act('readActions',{id})).version;
  }
  await assert.rejects(read(version));await f.act('persist',{id,enabled:true});
  await assert.rejects(read(''));
  assert.deepEqual(await read(version),{tasks:[{rowId:'2',text:'待核对',due:'',owner:''}],questions:[{rowId:'1',text:'如何测试？'}],total:1});
  assert.ok((await f.status()).every(m=>!m.granted&&!m.sharedCount&&!m.reads));
  await f.act('bookmark',{id,rowId:'1'});await assert.rejects(read(version));
  await f.act('persist',{id,enabled:false});await assert.rejects(read(version));
});

test('local comparison sees only current archive stars and never grants agent access',async t=>{
  const f=fixture({load:()=>[],save(){},remove(){}});t.after(f.dispose);
  const {id}=await f.act('rehearse',{title:'历史',mic:false});
  f.workers[0].event(speech('考研如何选择？'));f.workers[0].event(speech('读研未标注'));f.workers[0].exit();
  const b=await f.act('rehearse',{title:'当前',mic:false});
  const compare=(version:number)=>f.act('compareMarked',{id:b.id,historyId:id,term:'读研',version});
  await f.act('bookmark',{id,rowId:'1'});await assert.rejects(compare(1));
  await f.act('persist',{id,enabled:true});const result=await compare(1);
  assert.equal(result.count,1);assert.equal(result.items[0].text,'考研如何选择？');
  assert.ok((await f.status()).every(m=>!m.granted&&!m.sharedCount&&!m.reads));
  await f.act('bookmark',{id,rowId:'2'});await f.act('bookmark',{id,rowId:'1'});
  await assert.rejects(compare(1));assert.equal((await compare(3)).items[0].id,'2');
  await f.act('persist',{id,enabled:false});await assert.rejects(compare(3));
});

test('sharing is constrained to an explicit snapshot of starred lines, not future marks or other sessions',async()=>{
  const f=fixture({load:()=>[],save(){},remove(){}}),signal=new AbortController().signal;
  const {id}=await f.act('rehearse',{title:'历史',mic:false});
  f.workers[0].event(speech('已分享'));f.workers[0].event(speech('未分享'));f.workers[0].exit();
  await f.act('persist',{id,enabled:true});await f.act('bookmark',{id,rowId:'1'});
  const b={...(await f.act('rehearse',{title:'当前',mic:false})),sessionId:'B'};
  await f.act('bind',b);await f.act('permission',{...b,enabled:true});
  const ask=()=>f.query('B',{action:'history'},signal);
  assert.throws(ask);await f.act('share',{...b,historyId:id});
  await f.act('bookmark',{id,rowId:'2'});
  assert.deepEqual(ask().items.map(i=>i.text),['已分享']);
  assert.throws(()=>f.query('B',{action:'history',id},signal));
  assert.throws(()=>f.query('A',{action:'history'},signal));
  assert.equal(f.query('B',{action:'line',lineId:'1'},signal).items.length,0);
  await f.act('bookmark',{id,rowId:'1'});assert.throws(ask);
  await f.act('share',{...b,historyId:id});await f.act('permission',{...b,enabled:false});
  await f.act('permission',{...b,enabled:true});assert.throws(ask);
  await f.act('share',{...b,historyId:id});await f.act('delete',{id});assert.throws(ask);f.dispose();
});

test('only the granted bound session can read evidence; no argument can select a meeting',async()=>{
  const {act,query,status,workers,dispose}=fixture();
  const signal=new AbortController().signal;
  const read=(session:unknown)=>query(session,{action:'recent'},signal);
  const make=async(sessionId:string)=>{
    const {id}=await act('rehearse',{mic:false,title:'测试'});
    await act('bind',{id,sessionId});return id;
  };
  const a=await make('A'),b=await make('B');
  workers[0].event(speech('甲会议'));workers[1].event(speech('乙会议'));
  const permit=(enabled:boolean)=>act('permission',{id:a,sessionId:'A',enabled});
  assert.throws(()=>read('A'),PanelError);
  await assert.rejects(act('permission',{id:b,sessionId:'A',enabled:true}),PanelError);
  await permit(true);
  for(const s of [null,undefined,'B','C',''])assert.throws(()=>read(s),PanelError);
  assert.throws(()=>query('A',{action:'recent',id:b},signal));
  assert.throws(()=>query('A',{action:'recent'},AbortSignal.abort()));
  assert.equal(query('A',{action:'line',lineId:'1'},signal).items[0].text,'甲会议');
  assert.deepEqual((await status()).find(m=>m.id===a)?.citations,['1']);
  await permit(false);assert.throws(()=>read('A'),PanelError);
  await permit(true);workers[0].exit();
  for(let i=1;i<30;i++)assert.equal(read('A').readsRemaining,29-i);
  assert.throws(()=>read('A'),PanelError);
  await permit(false);await assert.rejects(permit(true),PanelError);
  await act('delete',{id:a});assert.throws(()=>read('A'),PanelError);
  dispose();assert.throws(()=>read('B'),PanelError);
});

test('session links are exclusive, idempotent and independent of worker lifetime',async()=>{
  const {act,status,workers}=fixture();
  const create=async()=>(await act('rehearse',{title:'同名演练',mic:false})).id!;
  const [a,b]=await Promise.all([create(),create()]);
  const bind=(id:string,sessionId:unknown)=>act('bind',{id,sessionId});
  for(const invalid of ['',null,'a b','x'.repeat(257)])await assert.rejects(bind(a,invalid),PanelError);
  await bind(a,'session-a');await bind(a,'session-a');
  await assert.rejects(bind(b,'session-a'),PanelError);
  await assert.rejects(bind(a,'session-b'),PanelError);
  workers[1].exit();await bind(b,'session-b');
  assert.deepEqual((await status()).map(m=>[m.id,m.sessionId]),[[b,'session-b'],[a,'session-a']]);
  await act('delete',{id:b});await assert.rejects(bind(b,'session-b'),PanelError);
  assert.equal((await status())[0].sessionId,'session-a');
  assert.deepEqual(workers[0].commands,[]);
});

test('question links point to the correct row, and never cross a pause',async()=>{
  const {sources,start,workers,act}=fixture();
  const id=await start((await sources())[0].id);
  const {event}=workers[0];
  event(speech('芯片验证怎么做？'));
  event(speech('芯片验证用仿真。','应用音频',100));
  event(speech('开发板能否量产？','应用音频',200));
  event({kind:'state',state:'paused'});
  event({kind:'state',state:'streaming'});
  event(speech('开发板量产。','应用音频',300));
  assert.deepEqual((await act('review',{id})).items,[{question:'1',response:'2'},{question:'3',response:undefined}]);
});

test('concurrent selections cannot double-book a PID or either direction of its process tree',async()=>{
  for(const [first,second] of [[0,0],[0,1],[1,0]]){
    const {sources,start,workers}=fixture();
    const a=(await sources())[first].id,b=(await sources())[second].id;
    assert.notEqual(a,b);
    const results=await Promise.allSettled([start(a),start(b)]);
    assert.equal(workers.length,1);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    const failure=results.find(r=>r.status==='rejected');
    assert.ok(failure?.reason instanceof PanelError);
    assert.match(failure.reason.message,/重叠/);
  }
});

test('selection is opaque, single-use, time limited and bound to the original process identity',async t=>{
  const {sources,start,targets,workers}=fixture();
  let now=1000;
  t.mock.method(Date,'now',()=>now);
  const [a,b,c,d]=await sources();
  assert.deepEqual(a,{id:a.id,name:'应用11',active:true});
  await assert.rejects(start('11'),/过期/);
  targets[0].started='130000000000000099';
  await assert.rejects(start(a.id),/退出或重新启动/);
  await assert.rejects(start(a.id),/过期/);
  targets[1].name='另一应用';
  await assert.rejects(start(b.id),/退出或重新启动/);
  targets.splice(2,1);
  await assert.rejects(start(c.id),/退出或重新启动/);
  now+=300001;
  await assert.rejects(start(d.id),/过期/);
  assert.equal(workers.length,0);
});

test('explicit consent, mic choice and local readiness are required; rehearsal has no live input',async()=>{
  const {act,sources,flags,workers}=fixture();
  const args={sourceId:(await sources())[0].id,title:'合成会议',mic:false};
  for(const extra of [{},{consent:false},{consent:'true'},{consent:true,mic:1},{consent:true,pid:11}])
    await assert.rejects(act('start',{...args,...extra}),PanelError);
  flags.windowsLocalReady=false;
  await assert.rejects(act('start',{...args,consent:true}),/授权/);
  assert.deepEqual(await sources(),[]);
  await assert.rejects(act('rehearse',args),PanelError);
  const demo={title:'合成',mic:true};
  flags.offlineRehearsalReady=false;
  await assert.rejects(act('rehearse',demo),/尚未就绪/);
  flags.offlineRehearsalReady=true;
  await act('rehearse',demo);
  assert.deepEqual(workers.map(w=>w.start),[{type:'rehearse',mic:true}]);
});

test('mic stays reserved through pause and stopping; fourth live meeting waits for exit',async()=>{
  const {sources,start,act,status,workers,targets}=fixture();
  const [a,,b,c,d]=await sources();
  const id=await start(a.id,true);
  await assert.rejects(start(a.id,true),/过期/);
  const w=workers[0];
  assert.deepEqual(w.start,{type:'start',pid:11,started:targets[0].started,mic:true});
  w.event({kind:'state',state:'streaming'});
  await act('pause',{id});
  w.event({kind:'state',state:'paused'});
  await assert.rejects(start(b.id,true),/麦克风/);
  await act('resume',{id});
  await act('stop',{id});
  assert.deepEqual(w.commands,['pause','resume','stop']);
  await assert.rejects(start(c.id,true),/麦克风/);
  await start((await sources())[2].id);
  await start((await sources())[3].id);
  w.event({kind:'end',outcome:'stopped'});
  await assert.rejects(start(d.id),/三场/);
  w.exit();
  assert.equal((await status()).find(m=>m.id===id)?.state,'ended');
  await start((await sources())[4].id,true);
  assert.equal(workers.length,4);
});

test('pages and bookmarks stay meeting-local; status and returned pages do not expose mutable internals',async()=>{
  const {workers,start,sources,act,rows,status}=fixture();
  const [a,,b]=await sources();
  const id=await start(a.id),other=await start(b.id,true);
  const [x,y]=workers;
  x.event(speech('禁用的麦克风','本机麦克风'));
  for(let i=1;i<=201;i++)x.event(speech(`合成甲${i}`));
  y.event(speech('合成乙','本机麦克风'));
  const mark={id,rowId:'201'};
  await act('bookmark',mark);
  const page=await rows(id);
  assert.equal(page.rows!.length,200);
  assert.equal(page.more,true);
  page.rows![0].text='篡改';
  page.bookmarks!.pop();
  assert.equal((await rows(id)).rows![0].text,'合成甲1');
  assert.deepEqual(await rows(id,200),{rows:[{id:'201',text:'合成甲201',atMs:0,speaker:'应用音频'}],more:false,bookmarks:['201']});
  assert.deepEqual(await rows(other),{rows:[{id:'1',text:'合成乙',atMs:0,speaker:'本机麦克风'}],more:false,bookmarks:[]});
  await act('bookmark',mark);
  assert.deepEqual(await rows(id,201),{rows:[],more:false,bookmarks:[]});
  for(const offset of [-1,0.5,202])await assert.rejects(rows(id,offset),PanelError);
  for(const rowId of ['01','202'])await assert.rejects(act('bookmark',{id,rowId}),PanelError);
  assert.doesNotMatch(JSON.stringify(await status()),/合成甲|合成乙|"(?:pid|target|worker|rows|marks)":/);
  await assert.rejects(fixture().rows(id),PanelError);
});

test('large synthetic utterances paginate by text budget before the row limit',async()=>{
  const {workers,start,sources,rows}=fixture();
  const id=await start((await sources())[0].id);
  for(let i=0;i<4;i++)workers[0].event(speech('字'.repeat(16000)));
  const first=await rows(id);
  assert.deepEqual(first.rows!.map(r=>r.id),['1','2','3']);
  assert.equal(first.more,true);
  const last=await rows(id,3);
  assert.deepEqual(last.rows!.map(r=>r.id),['4']);
  assert.equal(last.more,false);
});

test('startup failure rolls back; crash clears meters and ignores late events until deletion',async()=>{
  const {flags,sources,start,status,workers,act,rows}=fixture();
  flags.failLaunch=true;
  await assert.rejects(start((await sources())[0].id),{message:'无法启动本地识别进程。'});
  assert.deepEqual(await status(),[]);
  flags.failLaunch=false;
  const id=await start((await sources())[0].id);
  const w=workers[0];
  await assert.rejects(act('delete',{id}),PanelError);
  w.event({kind:'state',state:'streaming'});
  for(const channel of ['remote','mic'])w.event({kind:'level',channel,value:2});
  assert.deepEqual((await status())[0].levels,{remote:1,mic:0});
  w.event(speech('中断前'));
  w.exit();
  w.event(speech('迟到'));
  w.event({kind:'state',state:'streaming'});
  const [meeting]=await status();
  assert.equal(meeting.state,'interrupted');
  assert.match(meeting.notice!,/中断/);
  assert.deepEqual(meeting.levels,{remote:0,mic:0});
  assert.deepEqual((await rows(id)).rows!.map(r=>r.text),['中断前']);
  await act('delete',{id});
  await assert.rejects(rows(id),PanelError);
});

test('cancellation and unload during source recheck prevent late launches and dispose all live workers once',async()=>{
  const {sources,start,workers,act,dispose}=fixture();
  const [a,,b,c,d]=await sources();
  await start(a.id);
  await start(b.id);
  const controller=new AbortController();
  const pending=act('start',{sourceId:c.id,mic:false,title:'合成',consent:true},controller.signal);
  controller.abort();
  await assert.rejects(pending,/取消/);
  const late=start(d.id);
  dispose();
  dispose();
  await assert.rejects(late,/取消/);
  await assert.rejects(act('status'),/取消/);
  assert.deepEqual(workers.map(w=>w.disposed),[1,1]);
});
