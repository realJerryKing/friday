import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { openAsr } from '../src/asr.ts';
import { audioMeeting } from '../src/audio.ts';

class FakeSocket {
  static OPEN = 1;
  static current: FakeSocket;
  sent: (string | Uint8Array)[] = [];
  readyState = 1;
  bufferedAmount = 0;
  url: URL;
  protocols: string[];
  constructor(url: string, protocols: string[]) {
    if (protocols.includes('invalid secret')) throw new Error('invalid secret');
    FakeSocket.current = this;
    this.url = new URL(url);
    this.protocols = protocols;
  }
  onopen = () => {};
  onerror = () => {};
  onclose = (_: { code: number }) => {};
  onmessage = (_: { data: string }) => {};
  send(frame: string | Uint8Array) { this.sent.push(frame); }
  close() { this.readyState = 3; }
  result(transcript: string, final = true) {
    this.onmessage({ data: JSON.stringify({ type: 'Results', is_final: final,
      start: 1.125, duration: 0.2, channel: { alternatives: [{ transcript }] } }) });
  }
}

function setup(t: TestContext,signal?:AbortSignal) {
  const original = globalThis.WebSocket;
  t.after(() => { globalThis.WebSocket = original; });
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const text = t.mock.fn();
  const failure = t.mock.fn();
  const opening = openAsr('synthetic', text, failure,signal);
  return { opening, socket: FakeSocket.current, text, failure };
}

test('synthetic PCM through ASR protocol, local question and cited minutes',async t=>{
  const original=globalThis.WebSocket;
  t.after(()=>{globalThis.WebSocket=original;});
  globalThis.WebSocket=FakeSocket as unknown as typeof WebSocket;
  const events:Record<string,unknown>[]=[];
  let command:(line:string)=>void;
  const ok=await audioMeeting({mic:false,now:()=>0,emit:event=>events.push(event),
    controls:receive=>{command=receive;return ()=>{};},
    connect:(_,send,fail,signal)=>{
      const pending=openAsr('synthetic',send,fail,signal);
      FakeSocket.current.onopen();
      return pending;
    },
    async *capture(){
      const pcm=Buffer.alloc(640,3).toString('base64');
      for(let i=0;i<70;i++) yield JSON.stringify({channel:'remote',atMs:i*20,pcm});
      const socket=FakeSocket.current;
      socket.result('草稿',false);
      socket.result('项目周二评审');
      command('项目');
      command('/stop');
      setImmediate(()=>socket.onmessage({data:JSON.stringify({type:'Metadata'})}));
    }});
  assert.ok(ok);
  assert.equal(FakeSocket.current.sent.length,71);
  assert.equal(FakeSocket.current.sent.at(-1),'{"type":"CloseStream"}');
  assert.doesNotMatch(JSON.stringify(events),/草稿/);
  for(const kind of ['answer','end']) {
    const output=JSON.stringify(events.find(e=>e.kind===kind));
    assert.match(output,/项目周二评审/);
    assert.match(output,/a1/);
  }
});

test('中止未完成的握手不等超时，不触发断线告警',async t=>{
  const controller=new AbortController();
  const {opening,socket,failure}=setup(t,controller.signal);
  controller.abort();
  await assert.rejects(opening,e=>e===controller.signal.reason);
  socket.onopen();
  t.mock.timers.tick(12000);
  assert.equal(socket.readyState,3);
  assert.equal(socket.sent.length,0);
  assert.equal(failure.mock.callCount(),0);
});

test('单声道普通话，二进制音频，空闲保活，关闭时接收尾句', async t => {
  const { opening, socket, text, failure } = setup(t);
  assert.equal(socket.url.origin + socket.url.pathname, 'wss://api.deepgram.com/v1/listen');
  assert.deepEqual(socket.protocols, ['token', 'synthetic']);
  assert.deepEqual(Object.fromEntries(socket.url.searchParams), {
    model: 'nova-3', language: 'zh-CN', encoding: 'linear16', sample_rate: '16000',
    channels: '1', punctuate: 'true', interim_results: 'false',
  });
  socket.onopen();
  const stream = await opening;
  const pcm = new Uint8Array([1, 2]);
  t.mock.timers.tick(2000);
  stream.write(pcm);
  stream.write(new Uint8Array());
  t.mock.timers.tick(2999);
  assert.deepEqual(socket.sent, [pcm]);
  t.mock.timers.tick(1);
  t.mock.timers.tick(3000);
  socket.result('临时', false);
  socket.result('  ');
  socket.result(' 确认 ');
  const closing = stream.close();
  assert.equal(stream.close(), closing);
  stream.write(pcm);
  t.mock.timers.tick(3000);
  assert.deepEqual(socket.sent, [pcm, '{"type":"KeepAlive"}', '{"type":"KeepAlive"}', '{"type":"CloseStream"}']);
  socket.result('尾句');
  socket.onmessage({ data: '{"type":"Metadata"}' });
  await closing;
  socket.result('迟到');
  t.mock.timers.tick(10000);
  assert.deepEqual(text.mock.calls.map(c => c.arguments), [['确认', 1125, 1325], ['尾句', 1125, 1325]]);
  assert.equal(failure.mock.callCount(), 0);
});

test('连接超时或凭据无效时仅返回安全错误', async t => {
  const { opening, socket, text, failure } = setup(t);
  t.mock.timers.tick(10000);
  await assert.rejects(opening, { message: 'Deepgram 连接失败' });
  await assert.rejects(openAsr('invalid secret', text, failure), { message: 'Deepgram 连接失败' });
  await assert.rejects(openAsr(' ', text, failure), /DEEPGRAM_API_KEY/);
  assert.equal(socket.readyState, 3);
  assert.equal(failure.mock.callCount(), 0);
});

for (const reason of ['积压', '关闭超时', '断线', '无效响应']) {
  test(`${reason}时停止发送并仅报告一次失败`, async t => {
    const { opening, socket, text, failure } = setup(t);
    socket.onopen();
    const stream = await opening;
    if (reason === '积压') {
      socket.bufferedAmount = 128000;
      stream.write(new Uint8Array(2));
      assert.equal(socket.sent.length, 0);
    } else if (reason === '关闭超时') {
      void stream.close();
      t.mock.timers.tick(5000);
    } else if (reason === '断线') socket.onclose({ code: 1006 });
    else socket.onmessage({ data: 'synthetic' });
    assert.equal(socket.readyState, 3);
    socket.onerror();
    socket.result('迟到');
    await stream.close();
    assert.equal(text.mock.callCount(), 0);
    assert.deepEqual(failure.mock.calls.map(c => c.arguments), [[]]);
  });
}
