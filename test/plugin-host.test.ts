import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, inject } from '../plugin/index.js'

function mount(t: import('node:test').TestContext) {
  let command, tool, release, unload
  apply({
    commands: { register(def) { command = def } },
    tools: { register(def) { tool = def } },
    on(name, listener) {
      assert.equal(name, 'agent/disposed')
      release = listener
    },
    effect(setup) { unload = setup() },
  })
  t.after(() => unload())
  const context = (id: string) => ({ agent: { id }, signal: new AbortController().signal })
  const call = (action: string, id = 'a') => tool.execute({ action }, context(id))
  const slash = (rawInput: string, id = 'a') => command.handler({ ...context(id), rawInput })
  return { command, tool, release, unload, context, call, slash }
}

test('Friday: both entry points control one synthetic rehearsal per session', async t => {
  const { command, tool, call, slash } = mount(t)
  assert.deepEqual(inject, ['commands', 'tools'])
  assert.equal(command.name, 'friday')
  assert.equal(tool.name, 'friday')
  assert.equal(command.recordInput, false)
  assert.equal((await call('start')).state, 'running')
  assert.equal(JSON.parse(slash(' status', 'b').text).state, 'idle')
  const paused = slash('  pause ')
  assert.equal(paused.kind, 'success')
  const snapshot = await call('status')
  assert.equal(snapshot.state, 'paused')
  assert.deepEqual(JSON.parse(paused.text), snapshot)
  assert.deepEqual(tool.output.render({}, snapshot), [{ type: 'text', text: paused.text }])
  assert.equal(JSON.parse(slash(' resume').text).state, 'running')
  assert.equal((await call('stop')).state, 'ended')
})

test('Friday: reject unknown actions, extra input, missing session and cancellation', async t => {
  const { tool, context, call, slash } = mount(t)
  for (const action of ['', 'record', 'start --mic', 'start\nstop', 'approve']) {
    const result = slash(action)
    assert.equal(result.kind, 'error')
    await assert.rejects(call(action), { message: result.text })
  }
  await assert.rejects(tool.execute({ action: 'start', session: 'b' }, context('a')), /action/)
  await assert.rejects(tool.execute({ action: 'start' }, { signal: AbortSignal.abort() }), /取消/)
  await assert.rejects(tool.execute({ action: 'start' }, { signal: context('a').signal }), /会话/)
  assert.equal((await call('status')).state, 'idle')
})

test('Friday: agent disposal resets only its session; unload rejects stale calls', async t => {
  const { release, context, call, unload, slash } = mount(t)
  await call('start', 'a')
  await call('start', 'b')
  release(context('a'))
  assert.equal((await call('status', 'a')).state, 'idle')
  assert.equal((await call('status', 'b')).state, 'running')
  unload()
  assert.equal(slash(' start').kind, 'error')
  await assert.rejects(call('start'), /取消/)
})
