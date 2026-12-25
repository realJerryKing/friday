import assert from 'node:assert/strict';
import test from 'node:test';
import { bundledCli, createFeishuMeeting, meetingNumber } from '../src/feishu.ts';
import { attend } from '../src/attend.ts';
import { Memory } from '../src/memory.ts';

const id = '9000000000000000001';
const number = '012345678';
const joined = {meeting:{id, meeting_no:number, start_time:'1800000000'}};
const ok = (data:unknown) => JSON.stringify({ok:true,identity:'bot',data});
const page = {...joined, events:[], has_more:false};
const caption = {event_type:'transcript_received', event_id:'a', payload:{transcript_received_items:[
  {sentence_id:'S1', speaker:{user_name:'甲'}, text:'测试通过才发布', start_time_ms:'1800000001234'},
]}};

test('only explicit Feishu links or nine digits; meeting ID must stay a long string', async () => {
  assert.equal(meetingNumber('https://vc.feishu.cn/j/012345678?x=1'), number);
  for (const bad of ['https://feishu.cn.example/j/012345678', '012345678;echo', id, 'https://vc.feishu.cn/docx/012345678']) {
    assert.throws(() => meetingNumber(bad));
  }
  for (const response of [ok({meeting:{id:number}}), ok({meeting:{id:1e18}}), ok({meeting:{id,meeting_no:'111111111'}}), '{"ok":false}', '{"dry_run":true}']) {
    await assert.rejects(createFeishuMeeting(async () => response).join(number));
  }
});

test('application permission and host settings failures have distinct remedies and no retry', async () => {
  for (const code of [99991672,121016,121026,121027]) {
    const out:Record<string,unknown>[] = [];
    const calls:string[] = [];
    const ok = await attend({target:number,signal:new AbortController().signal,emit:e=>out.push(e),cli:async args=>{
      calls.push(args[1]);
      return JSON.stringify({ok:false,error:{code,message:'private-data'}});
    }});
    assert.equal(ok,false);
    assert.deepEqual(calls,['+meeting-join']);
    assert.equal(out[1].code,code);
    assert.match(String(out[1].reason),code===99991672 ? /vc:meeting.bot.join:write/ : /AI 总结/);
    if (code===121027) assert.match(String(out[1].reason),/AI 总结未开启/);
    assert.doesNotMatch(JSON.stringify(out),/private-data/);
  }
});

test('all documented join errors and unrecognized API codes survive sanitization', async () => {
  for (const code of [...Array.from({length:18},(_,i)=>121001+i),121026,98765432]) {
    const cli = async () => JSON.stringify({ok:false,error:{code,message:'private-value'}});
    await assert.rejects(createFeishuMeeting(cli).join(number), (e:Error & {code?:number})=>{
      assert.equal(e.code,code);
      assert.doesNotMatch(e.message,/private-value/);
      if(code===121014) assert.match(e.message,/尚未开始/);
      if(code===121026) assert.match(e.message,/不支持 AI 总结/);
      return true;
    });
  }
});

test('bot identity, opaque cursor, partial pages and retryable leave', async () => {
  const calls:string[][] = [];
  const replies = [ok(joined),ok({...page,page_token:'cursor'}),ok({...page,has_more:true}),ok({...page,meeting:{id:'123'}}),'{"ok":false}',ok({})];
  const bot = createFeishuMeeting(async args => { calls.push(args); return replies.shift()!; });
  await assert.rejects(bot.events(), /Not in/);
  await bot.join(number);
  await assert.rejects(bot.join(number));
  await bot.events();
  await assert.rejects(bot.events(), /incomplete/);
  await assert.rejects(bot.events(), /mismatch/);
  await assert.rejects(bot.leave());
  assert.equal(bot.meetingId,id);
  await bot.leave(); await bot.leave();
  assert.equal(calls.length,6);
  assert.ok(calls.every(args => args[2] === '--as' && args[3] === 'bot'));
  assert.deepEqual(calls[0].slice(4),['--meeting-number',number,'--format','json']);
  assert.ok(calls[1].includes('--page-all'));
  assert.deepEqual(calls[2].slice(-2),['--page-token','cursor']);
  assert.deepEqual(calls.at(-1)?.slice(4),['--meeting-id',id,'--format','json']);
});

test('one session: silence, local question, duplicate subtitle, abort and verified departure', async () => {
  const ctrl = new AbortController();
  const db = new Memory(':memory:');
  const events:Record<string,unknown>[] = [];
  const calls:string[] = [];
  let reads = 0;
  const success = await attend({target:number,signal:ctrl.signal,interval:1,save:db.save.bind(db),
    question:() => reads === 2 ? '发布条件是什么？' : undefined,
    emit:e => {events.push(e); if (e.kind === 'answer') ctrl.abort();},
    cli:async args => {
      calls.push(args[1]);
      if (args[1] === '+meeting-join') return ok(joined);
      if (args[1] === '+meeting-leave') return ok({});
      if (++reads > 2) throw Error('unexpected request');
      return ok(reads === 1 ? page : {...page,events:[caption,caption]});
    }});
  assert.equal(success,true);
  assert.deepEqual(calls,['+meeting-join','+meeting-events','+meeting-events','+meeting-leave']);
  assert.equal(events.filter(e=>e.kind==='upsert').length,1);
  assert.match(String(events.find(e=>e.kind==='answer')?.text),/测试通过才发布/);
  assert.equal(events.at(-1)?.saved,true);
  assert.equal(db.load(`vc-${id}`)?.status,'stopped');
  assert.equal(db.load(`vc-${id}`)?.rows[0].atMs,1234);
  db.close();
});

test('abort during an empty read, late reply discarded, leave failure visible', async () => {
  const ctrl = new AbortController();
  const events:Record<string,unknown>[] = [];
  const result = await attend({target:number,signal:ctrl.signal,emit:e=>events.push(e),cli:async args=>{
    if(args[1]==='+meeting-join') return ok(joined);
    if(args[1]==='+meeting-leave') return '{"ok":false}';
    ctrl.abort(); return ok({...page,events:[caption]});
  }});
  assert.equal(result,false);
  assert.ok(events.some(e=>e.state==='leave-unconfirmed'));
  assert.ok(!events.some(e=>e.kind==='upsert'));
});

test('unsupported conference settings stop without rejoining, remote end never ends the meeting', async () => {
  for (const code of [120002,120004,20001]) {
    const calls:string[] = [];
    const out:unknown[]=[];
    await attend({target:number,signal:new AbortController().signal,emit:e=>out.push(e),cli:async args=>{
      calls.push(args[1]);
      if(args[1]==='+meeting-join') return ok(joined);
      if(args[1]==='+meeting-leave') return ok({});
      return JSON.stringify({ok:false,error:{code,message:'synthetic-secret'}});
    }});
    assert.deepEqual(calls,['+meeting-join','+meeting-events',...(code===120002?['+meeting-leave']:[])]);
    assert.doesNotMatch(JSON.stringify(out),/synthetic-secret/);
  }
});

test('CLI hides process errors and passes arguments literally', async () => {
  const previous = process.env.FRIDAY_LARK_CLI;
  process.env.FRIDAY_LARK_CLI = process.execPath;
  try {
    const payload = 'x;process.exit(9);$(echo injected)';
    assert.equal(await bundledCli(['-e','process.stdout.write(process.argv[1])',payload]),payload);
    await assert.rejects(bundledCli(['-e','process.stderr.write("synthetic-secret");process.exit(1)']), error => {
      assert.doesNotMatch((error as Error).message,/synthetic-secret/); return true;
    });
  } finally {
    if (previous === undefined) delete process.env.FRIDAY_LARK_CLI;
    else process.env.FRIDAY_LARK_CLI = previous;
  }
});

test('transient read failures reuse cursor and never replay join or leave', async () => {
  for (const recover of [true,false]) {
    const ctrl = new AbortController();
    const calls:string[][] = [];
    const emitted:Record<string,unknown>[] = [];
    let reads = 0;
    const result = await attend({target:number, signal:ctrl.signal, interval:1, emit:e=>{
      emitted.push(e);
      if(e.kind==='upsert') ctrl.abort();
    }, cli:async args=>{
      calls.push(args);
      if(args[1]==='+meeting-join') return ok(joined);
      if(args[1]==='+meeting-leave') return ok({});
      if(++reads === 1) return ok({...page,page_token:'read-more'});
      assert.ok(reads<=4);
      if(recover && reads===4) return ok({...page,events:[caption]});
      return JSON.stringify({ok:false,error:{message:'ECONNRESET'}});
    }});
    assert.equal(result,recover);
    assert.equal(reads,4);
    assert.equal(calls.length,6);
    assert.ok(calls.slice(2,5).every(args=>args.at(-1)==='read-more'));
    assert.deepEqual(emitted.filter(e=>e.state==='reconnecting').map(e=>e.retryMs),[1,2]);
    assert.equal(emitted.filter(e=>e.state==='read-restored').length,Number(recover));
    assert.equal(emitted.at(-1)?.outcome,recover?'stopped':'interrupted');
  }
});
