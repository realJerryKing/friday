import { createManager } from './engine.js'
import { localHost, PanelError } from './local.js'

export const inject = ['commands', 'tools', 'connection']
const actions = ['status','start','pause','resume','stop']
const ids = ['course','riscv','community']
const description = '全局 Friday 会议中心（仅合成演练，不采集或入会）。status 查看三场；控制时指定 id：course 课程、riscv 开发板、community 读书会。所有对话共享演练状态。'

export function apply(ctx) {
  const manager = createManager()
  const local = localHost()
  let closed = false
  ctx.effect(() => () => { closed = true; local.dispose(); manager.dispose() })
  function run(args, signal) {
    if (closed || signal.aborted) throw Error('Friday 演练请求已取消。')
    if (!args || !Object.hasOwn(args,'action') || !actions.includes(args.action) ||
        Object.keys(args).some(k => k !== 'action' && k !== 'id') ||
        ((args.action !== 'status' || args.id !== undefined) && !ids.includes(args.id))) {
      throw Error('Friday: status 或 start|pause|resume|stop + course|riscv|community')
    }
    return manager.act(args.action,args.id)
  }
  // Synthetic scripts only. Never expose real meeting data via this shared path.
  ctx.connection.rpc.handle('/friday', async (endpoint,args,signal,peer) => {
    if (peer?.principal?.kind !== 'owner' || peer.signal.aborted || signal.aborted)
      return {ok:false,error:{code:'forbidden',message:'Owner connection required',details:{}}}
    try {
      if (endpoint === 'local') return {ok:true,value:await local.act(args,AbortSignal.any([signal,peer.signal]))}
      if (endpoint !== 'rehearsal') throw Error()
      return {ok:true,value:run(args,signal)}
    } catch (error) { return {ok:false,error:{code:'invalid-request',message:error instanceof PanelError?error.message:'Invalid Friday request',details:{}}} }
  })
  ctx.commands.register({name:'friday',description,input:{hint:'status | start|pause|resume|stop course|riscv|community'},recordInput:false,
    handler({rawInput,signal}) {
      try {
        const [action,id,extra] = rawInput.trim().split(/[ \t]+/)
        if (extra) throw Error('Friday: 参数过多')
        return {kind:'success',text:JSON.stringify(run({action,id},signal))}
      } catch(error) { return {kind:'error',text:error.message} }
    }})
  ctx.tools.register({name:'friday',description,host:'independent',
    parameters:{type:'object',required:['action'],additionalProperties:false,
      properties:{action:{type:'string',enum:actions},id:{type:'string',enum:ids}}},
    async execute(args,exec) { return {...run(args,exec.signal),version:'0.3.5-alpha.1'} },
    output:{schema:{type:'object',required:['meetings'],properties:{version:{type:'string'},meetings:{type:'array',items:{type:'object',additionalProperties:true}}}},
      render:(_,value)=>[{type:'text',text:JSON.stringify(value)}]}})
}
