import assert from 'node:assert/strict'
import test from 'node:test'
import {apply} from '../plugin/index.js'
import {archive} from '../src/archive.ts'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

test('bundled host: owner grants one topic, root tool submits verified quote and owner reviews',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'friday-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const id=randomUUID(),sessionId='synthetic',signal=new AbortController().signal
  archive(join(dir,'data','friday')).save({id,sessionId,version:1,title:'演练',state:'ended',startedAt:0,endedAt:9000,
    rehearsal:true,mic:false,epochs:[],reads:29,chars:0,marks:[],rows:[{id:'1',speaker:'应用音频',text:'我想试试工程实践',atMs:1000}],
    plan:{version:1,goal:'实践',topics:[{title:'项目经验',budget:5}]}})
  let tool,rpc,dispose
  apply({profileContext:{dir},commands:{register(){}},tools:{register(d){if(d.name==='friday_evidence')tool=d}},
    connection:{rpc:{handle(_,fn){rpc=fn}}},effect(setup){dispose=setup()}})
  t.after(()=>dispose())
  const ui=(action,data={},kind='owner')=>rpc('local',{action,id,sessionId,...data},signal,{principal:{kind},signal})
  const call=args=>tool.execute(args,{agent:{id:sessionId,session:{header:{}},options:{}},signal})
  assert.ok((await ui('permission',{enabled:true})).ok)
  const pick={version:1,topic:0}
  assert.equal((await ui('authorizeTopic',pick,'guest')).ok,false)
  await assert.rejects(call({action:'strategy'}))
  assert.ok((await ui('authorizeTopic',pick)).ok)
  const packet=JSON.parse(tool.output.render({},await call({action:'strategy'}))[0].text)
  assert.equal(packet.readsRemaining,0);assert.deepEqual(packet.related,['1'])
  const answer={action:'suggest',ticket:packet.ticket,finding:'意向并非决定',question:'想做什么项目？',quotes:[{id:'1',text:'工程实践'}]}
  assert.equal((await call(answer)).scope,'submitted')
  assert.equal((await ui('strategyView')).value.view.card.question,answer.question)
  await ui('permission',{enabled:false});await assert.rejects(call(answer))
  assert.equal((await ui('strategyView')).ok,false)
})

function mount(t: import('node:test').TestContext) {
  let command,tool,rpc,unload,evidence
  apply({commands:{register(d){command=d}},tools:{register(d){if(d.name==='friday_evidence')evidence=d;else tool=d}},
    connection:{rpc:{handle(path,fn){assert.equal(path,'/friday');rpc=fn}}},
    effect(setup){unload=setup()}})
  t.after(()=>unload())
  const signal=new AbortController().signal
  const ui=(action,id?,kind='owner')=>rpc('rehearsal',{action,id},signal,{principal:{kind},signal})
  const call=(args)=>tool.execute(args,{agent:{id:'a'},signal})
  const slash=(rawInput)=>command.handler({rawInput,agent:{id:'b'},signal})
  return {ui,call,slash,unload,tool,evidence}
}

test('evidence rejects missing identity, delegated agents and unbound sessions',async t=>{
  const {evidence}=mount(t)
  const signal=new AbortController().signal
  const call=agent=>evidence.execute({action:'recent'},{agent,signal})
  for(const agent of [undefined,{id:'a'},{id:'a',session:{header:{delegationDepth:1}},options:{subagentDepth:0}},
    {id:'a',session:{header:{}},options:{subagentDepth:1}}])await assert.rejects(call(agent),/主对话/)
  await assert.rejects(call({id:'a',session:{header:{}},options:{}}),/无读取权限/)
})

test('one Host shares three isolated rehearsals between sessions, tools and owner panel',async t=>{
  const {ui,call,slash,tool}=mount(t)
  assert.equal((await ui('start','course')).ok,true)
  await call({action:'start',id:'riscv'})
  assert.equal(slash('start community').kind,'success')
  assert.deepEqual((await ui('status')).value.meetings.map(m=>m.state),['running','running','running'])
  const paused=JSON.parse(slash('pause course').text).meetings[0]
  assert.equal(paused.state,'paused')
  assert.deepEqual((await call({action:'status'})).meetings[0],paused)
  assert.equal((await ui('resume','course')).value.meetings[0].state,'running')
  const end=await call({action:'stop',id:'riscv'})
  assert.deepEqual(end.meetings.map(m=>m.state),['running','ended','running'])
  assert.deepEqual(JSON.parse(tool.output.render({},end)[0].text),end)
})

test('reject unsupported inputs, non-owner RPC, cancellation and stale controls',async t=>{
  const {ui,call,slash,tool,unload}=mount(t)
  assert.equal((await ui('start','course','guest')).ok,false)
  for(const raw of ['','record course','start','start course --mic','start\nstop','pause invalid']) assert.equal(slash(raw).kind,'error')
  for(const args of [{action:'start'},{action:'start',id:'x'},{action:'start',id:'course',mic:true}])await assert.rejects(call(args))
  await assert.rejects(tool.execute({action:'status'},{signal:AbortSignal.abort()}),/取消/)
  assert.ok((await ui('status')).value.meetings.every(m=>m.state==='idle'))
  unload();assert.equal((await ui('status')).ok,false);await assert.rejects(call({action:'status'}),/取消/)
})
