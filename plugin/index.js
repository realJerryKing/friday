import { createEngine } from './engine.js'

export const inject = ['commands', 'tools']

const actions = ['status', 'start', 'pause', 'resume', 'stop']
const hint = actions.join(' | ')
const description = '查看或控制当前会话的 Friday 合成会议演练，返回演练快照。不录音、不连接真实会议，也不授予权限。'

export function apply(ctx) {
  const sessions = new Map()
  let closed = false

  function release(id) {
    const engine = sessions.get(id)
    sessions.delete(id)
    engine?.dispose()
  }

  ctx.on('agent/disposed', ({ agent }) => release(agent.id))
  ctx.effect(() => () => {
    closed = true
    for (const id of sessions.keys()) release(id)
  })

  function run({ agent, signal }, action) {
    if (closed || signal.aborted) throw new Error('Friday 演练请求已取消。')
    if (typeof agent?.id !== 'string' || !agent.id) throw new Error('Friday 需要当前会话。')
    if (!actions.includes(action)) throw new Error(`演练操作仅支持：${hint}`)
    try {
      if (!sessions.has(agent.id)) sessions.set(agent.id, createEngine())
      return sessions.get(agent.id).act(action)
    } catch {
      throw new Error('Friday 演练操作失败，请检查当前演练状态。')
    }
  }

  ctx.commands.register({
    name: 'friday', description, input: { hint }, recordInput: false,
    handler(invocation) {
      try {
        const snapshot = run(invocation, invocation.rawInput.trim())
        return { kind: 'success', text: JSON.stringify(snapshot) }
      } catch (error) {
        return { kind: 'error', text: error.message }
      }
    },
  })

  ctx.tools.register({
    name: 'friday', description, host: 'independent',
    parameters: {
      type: 'object', required: ['action'], additionalProperties: false,
      properties: { action: { type: 'string', enum: actions } },
    },
    async execute(args, exec) {
      if (!args || !Object.hasOwn(args, 'action') || Object.keys(args).length !== 1) {
        throw new Error('Friday 仅接受 action 参数。')
      }
      return run(exec, args.action)
    },
    output: {
      schema: {
        type: 'object', required: ['state', 'elapsedMs', 'rows', 'notes'],
        properties: {
          state: { type: 'string', enum: ['idle', 'running', 'paused', 'ended'] },
          elapsedMs: { type: 'number' },
          rows: {
            type: 'array', items: {
              type: 'object', required: ['id', 'text', 'speaker', 'atMs'],
              properties: {
                id: { type: 'string' }, text: { type: 'string' },
                speaker: { type: 'string' }, atMs: { type: 'number' },
              },
            },
          },
          notes: {
            type: 'array', items: {
              type: 'object', required: ['text', 'refs'],
              properties: { text: { type: 'string' }, refs: { type: 'array', items: { type: 'string' } } },
            },
          },
        },
      },
      render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
  })
}
