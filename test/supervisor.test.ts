import assert from 'node:assert/strict';
import processes from 'node:child_process';
import {EventEmitter} from 'node:events';
import {basename,isAbsolute} from 'node:path';
import {test,type TestContext} from 'node:test';
import {launch} from '../src/supervisor.ts';

const start={type:'rehearse',mic:false} as const;

test('external Node uses only IPC and the minimal environment', {timeout:10000}, async t=>{
  const fork=processes.fork;
  const done=Promise.withResolvers<void>();
  const events:unknown[]=[];
  let options,worker;
  // Run only an inline echo fixture, never the actual audio entry point.
  t.mock.method(processes,'fork',(url,args,opts)=>{
    options=opts; worker=url;
    return fork(url,args,{...opts,execArgv:['-e',`
      process.on('message',input=>{
        process.send({kind:'echo',input});
        if(input.type==='stop') process.send({kind:'end',outcome:'stopped'},()=>process.disconnect());
      });
    `]});
  });
  const session=launch(start,e=>events.push(e),done.resolve);
  t.after(session.dispose);
  session.send('pause'); session.send('resume'); session.send('stop'); session.send('resume');
  await done.promise;
  assert.deepEqual(worker,new URL('../src/companion-worker.ts',import.meta.url));
  assert.ok(isAbsolute(options.execPath));
  assert.match(basename(options.execPath),/^node(\.exe)?$/i);
  assert.deepEqual(options.execArgv,[]);
  assert.deepEqual(options.stdio,['ignore','ignore','ignore','ipc']);
  assert.deepEqual(Object.keys(options.env).sort(),['SystemRoot','WINDIR']);
  assert.deepEqual(events,[...[start,{type:'pause'},{type:'resume'},{type:'stop'}].map(input=>({kind:'echo',input})),
    {kind:'end',outcome:'stopped'}]);
});

function fake(t:TestContext) {
  const child=Object.assign(new EventEmitter(),{pid:123,connected:true,kill:t.mock.fn(),send:t.mock.fn()});
  t.mock.method(processes,'fork',()=>child);
  const event=t.mock.fn(),exit=t.mock.fn();
  const session=launch(start,event,exit);
  t.after(()=>child.emit('close'));
  return {child,event,exit,session};
}

test('stop watchdog survives late messages and releases only once after close',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {child,event,exit,session}=fake(t);
  session.send('stop'); session.send('stop');
  child.emit('message',{kind:'meter'});
  t.mock.timers.tick(12000);
  session.dispose();
  assert.equal(child.kill.mock.callCount(),1);
  assert.equal(child.send.mock.callCount(),2);
  assert.equal(exit.mock.callCount(),0);
  child.emit('close'); child.emit('close');
  assert.equal(exit.mock.callCount(),1);
  assert.deepEqual(event.mock.calls.at(-1)?.arguments,[{kind:'end',outcome:'interrupted'}]);
});

test('terminal notification does not release the worker; exit without close does',async t=>{
  const {child,event,exit}=fake(t);
  child.emit('message',{kind:'end',outcome:'stopped'});
  child.emit('disconnect');
  assert.equal(child.kill.mock.callCount(),0);
  assert.equal(exit.mock.callCount(),0);
  child.emit('exit',0);
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(exit.mock.callCount(),1);
  child.emit('close');
  assert.equal(exit.mock.callCount(),1);
  assert.equal(event.mock.callCount(),1);
});

test('loss of IPC without a terminal message cannot leave an active worker',t=>{
  const {child,exit}=fake(t);
  child.emit('message',{kind:'level'});
  child.emit('disconnect');
  assert.equal(child.kill.mock.callCount(),1);
  assert.equal(exit.mock.callCount(),0);
  child.emit('close');
  assert.equal(exit.mock.callCount(),1);
});

test('host exit handler terminates the worker and is removed on close',t=>{
  const listeners=process.listeners('exit');
  const {child,exit}=fake(t);
  const handler=process.listeners('exit').find(f=>!listeners.includes(f));
  assert.ok(handler);
  handler(0);
  assert.equal(child.kill.mock.callCount(),1);
  child.emit('error',Error('private'));
  assert.equal(exit.mock.callCount(),0);
  child.emit('close');
  assert.deepEqual(process.listeners('exit'),listeners);
});

test('synchronous launch failure reports a generic interruption asynchronously',async t=>{
  t.mock.method(processes,'fork',()=>{throw Error('private');});
  const history:unknown[]=[];
  const session=launch(start,e=>history.push(e),()=>history.push('exit'));
  session.send('stop'); session.dispose();
  assert.deepEqual(history,[]);
  await Promise.resolve();
  assert.deepEqual(history,[{kind:'end',outcome:'interrupted'},'exit']);
});
