import {randomUUID} from 'node:crypto';
import {links} from './links.ts';
import {evidence} from './panel-evidence.ts';
import type {launch} from './supervisor.ts';
import type {listSources} from './sources.ts';
import type {preflight} from '../scripts/preflight.ts';

type Source=Awaited<ReturnType<typeof listSources>>[number];
type Row={id:string;text:string;speaker:string;atMs:number};
type Entry={id:string;sessionId?:string;title:string;mic:boolean;source:string;rehearsal:boolean;startedAt:number;endedAt?:number;
  granted:boolean;reads:number;chars:number;citations:string[];
  state:'connecting'|'streaming'|'paused'|'stopping'|'ended'|'interrupted';notice?:string;
  progress?:number;rows:Row[];marks:Set<string>;epochs:number[];target?:Source;worker?:ReturnType<typeof launch>;levels:{remote:number;mic:number}};
export class PanelError extends Error {}
function reject(message='请求无效，请刷新后重试。'):never {throw new PanelError(message);}
const overlap=(a:Source,b:Source)=>a.pid===b.pid || a.ancestors.includes(b.pid) || b.ancestors.includes(a.pid);

// Only an owner panel gets this API. The tool and slash paths use a separate, synthetic manager.
export function companion(deps:{launch:typeof launch;listSources:typeof listSources;preflight:typeof preflight}) {
  const entries=new Map<string,Entry>();
  const choices=new Map<string,{target:Source;expires:number}>();
  let closed=false;
  async function discover(){
    try{return await deps.listSources();}catch{reject('无法列出应用音源，请检查 Windows 音频服务和音源组件。');}
  }
  async function act(args:Record<string,unknown>,signal:AbortSignal){
    const check=()=>{if(closed||signal.aborted)reject('操作已取消。');};
    check();
    if(!args || typeof args!=='object'||Array.isArray(args))reject();
    const {action,id,mic,title,sourceId,offset,rowId}=args;
    const exact=(...keys:string[])=>{if(Object.keys(args).some(k=>k!=='action'&&!keys.includes(k)))reject();};
    if(action==='status'){
      exact();
      return {meetings:Array.from(entries.values(),({rows,marks,epochs,target,worker,levels,...info})=>({...info,levels:{...levels},count:rows.length})).reverse()};
    }
    if(action==='sources'){
      exact();
      const {windowsLocalReady,offlineRehearsalReady,hints}=deps.preflight();
      let ready=windowsLocalReady,targets:Source[]=[];
      if(ready)try{targets=await discover();}catch{ready=false;hints.push('无法列出音源，请检查音频服务和音源组件。');}
      check();
      for(const [key,c] of choices)if(c.expires<Date.now())choices.delete(key);
      const sources=targets.slice(0,128).map(target=>{
        const token=randomUUID();
        choices.set(token,{target,expires:Date.now()+300_000});
        return {id:token,name:target.name,active:target.active};
      });
      while(choices.size>512)choices.delete(choices.keys().next().value!);
      return {ready,hints,sources,rehearsalReady:offlineRehearsalReady};
    }
    if(action==='start'||action==='rehearse'){
      const rehearsal=action==='rehearse';
      exact('mic','title',...rehearsal?[]:['sourceId','consent']);
      if(typeof mic!=='boolean'||typeof title!=='string'||!title.trim()||title.length>60||/[\x00-\x1f]/.test(title))reject('请输入 1–60 字的会议名称并确认麦克风选项。');
      const health=deps.preflight();
      let target:Source|undefined;
      if(rehearsal){if(!health.offlineRehearsalReady)reject('离线演练尚未就绪。');}
      else {
        if(args.consent!==true||typeof sourceId!=='string'||!health.windowsLocalReady)reject('请先确认采集授权和本地环境。');
        const choice=choices.get(sourceId);
        if(!choice||choice.expires<Date.now())reject('音源选择已过期，请刷新。');
        choices.delete(sourceId);
        const prior=choice.target;
        target=(await discover()).find(t=>t.pid===prior.pid&&t.started===prior.started&&t.name===prior.name);
        check();
        if(!target)reject('应用已退出或重新启动，请重新选择音源。');
      }
      // No await from the resource check through registration: concurrent starts cannot double-book.
      const live=[...entries.values()].filter(m=>m.endedAt===undefined);
      if(live.length>=3)reject('最多同时运行三场会议。');
      if(entries.size>=32)reject('请先导出并移除不再需要的会议。');
      if(target)for(const other of live){
        if(other.target&&mic&&other.mic)reject('麦克风已由另一场会议占用。');
        if(other.target&&overlap(target,other.target))reject('音源进程树重叠，请选择独立应用。');
      }
      const m:Entry={id:randomUUID(),title:title.trim(),mic,source:target?.name??'离线样本',target,rehearsal,
        granted:false,reads:0,chars:0,citations:[],
        startedAt:Date.now(),state:'connecting',rows:[],epochs:[],marks:new Set(),levels:{remote:0,mic:0}};
      let normal=false,chars=0;
      entries.set(m.id,m);
      function event(e:Record<string,unknown>){
        if(closed||m.endedAt!==undefined)return;
        if(e.kind==='state'&&m.state!=='stopping'&&(e.state==='connecting'||e.state==='streaming'||e.state==='paused')){
          m.state=e.state;
          if(e.state==='paused'&&m.epochs.at(-1)!==m.rows.length)m.epochs.push(m.rows.length);
          if(e.state!=='streaming')m.levels={remote:0,mic:0};
        }else if(e.kind==='level'&&m.state==='streaming'&&(e.channel==='remote'||(e.channel==='mic'&&mic))&&typeof e.value==='number'&&Number.isFinite(e.value)){
          m.levels[e.channel]=Math.min(1,Math.max(0,e.value));
        }else if(rehearsal&&e.kind==='progress'&&typeof e.value==='number'&&e.value<=1&&e.value>=(m.progress??0)){
          m.progress=e.value;
        }else if(e.kind==='upsert'&&e.row){
          const {text,speaker,atMs}=e.row as Row;
          if(typeof text!=='string'||!text.trim()||!Number.isSafeInteger(atMs)||atMs<0||!(speaker==='应用音频'||(mic&&speaker==='本机麦克风')))return;
          if(text.length>16384||m.rows.length>=100000||chars+text.length>8_000_000){
            if(!m.notice){m.notice='已达到单场内存上限，请导出记录。';m.state='stopping';m.worker?.send('stop');}return;
          }
          chars+=text.length;
          m.rows.push({id:String(m.rows.length+1),text,speaker,atMs});
        }else if(e.kind==='recovery'&&typeof e.notice==='string')m.notice=e.notice;
        else if(e.kind==='end'){normal=e.outcome==='stopped';m.state='stopping';}
      }
      function exit(){
        m.endedAt=Date.now();m.state=normal?'ended':'interrupted';m.levels={remote:0,mic:0};m.worker=undefined;
        if(!normal)m.notice??='本地识别意外中断，请核对音源、模型与授权后重新开始。';
      }
      try{m.worker=deps.launch(target?{type:'start',pid:target.pid,started:target.started,mic}:{type:'rehearse',mic},event,exit);}
      catch{entries.delete(m.id);reject('无法启动本地识别进程。');}
      return {id:m.id};
    }
    const m=typeof id==='string'?entries.get(id):undefined;
    if(!m)reject('会议不存在。');
    // A UI association only: never grant an agent permission to read the transcript.
    // Keep it through worker exit, so even a short rehearsal can finish before navigation.
    if(action==='bind'){
      exact('id','sessionId');
      const session=args.sessionId;
      if(typeof session!=='string'||!session||session.length>256||/[\s\x00-\x1f\x7f]/.test(session))reject();
      if((m.sessionId && m.sessionId!==session)||[...entries.values()].some(other=>other!==m&&other.sessionId===session))
        reject('会议或对话已绑定，请刷新后重试。');
      m.sessionId=session;
      return {id:m.id};
    }
    if(action==='permission'){
      exact('id','sessionId','enabled');
      if(!m.sessionId||m.sessionId!==args.sessionId||typeof args.enabled!=='boolean')reject();
      if(args.enabled && m.reads>=30)reject('本场读取次数已用完。');
      m.granted=args.enabled;
      if(!m.granted)m.citations=[];
      return {};
    }
    if(action==='review'){
      exact('id');
      const from=Math.max(0,m.rows.length-200);
      let epoch=0;
      const rows=m.rows.slice(from).map((r,i)=>{
        while(epoch<m.epochs.length&&m.epochs[epoch]<=i+from)epoch++;
        return {...r,segment:r.id,revision:1,topic:String(epoch)};
      }).sort((a,b)=>a.atMs-b.atMs);
      return {items:links({rows,gaps:[]}).map(link=>({question:link.question.segment,response:link.response?.segment}))};
    }
    if(action==='rows'){
      exact('id','offset');
      if(typeof offset!=='number'||!Number.isSafeInteger(offset)||offset<0||offset>m.rows.length)reject();
      const rows:Row[]=[];let size=0;
      for(let i=offset;i<m.rows.length&&rows.length<200&&size<48000;i++){
        rows.push({...m.rows[i]});size+=m.rows[i].text.length;
      }
      return {rows,more:offset+rows.length<m.rows.length,bookmarks:[...m.marks]};
    }
    if(action==='bookmark'){
      exact('id','rowId');
      if(typeof rowId!=='string'||m.rows[Number(rowId)-1]?.id!==rowId)reject();
      if(!m.marks.delete(rowId))m.marks.add(rowId);
      return {};
    }
    exact('id');
    if(action==='delete'&&m.endedAt!==undefined){entries.delete(m.id);return {};}
    if(!m.worker||m.state==='stopping')reject('会议正在结束或已结束。');
    if(action==='stop')m.state='stopping';
    else if(action==='resume'&&m.state==='paused')m.state='connecting';
    else if(action!=='pause'||m.state!=='streaming')reject('当前状态不允许该操作。');
    m.worker.send(action);return {};
  }
  // Session identity comes from the tool runtime, never from model arguments.
  function query(sessionId:unknown,args:Record<string,unknown>,signal:AbortSignal){
    if(closed||signal.aborted||typeof sessionId!=='string'||!sessionId)reject('当前对话无读取权限。');
    const m=[...entries.values()].find(entry=>entry.sessionId===sessionId);
    if(!m?.granted)reject('当前对话无读取权限。请在对应 Friday 右栏确认授权。');
    if(m.reads>=30)reject('本场读取次数已用完。');
    const result=evidence(m.rows,m.marks,m.epochs,args);
    m.reads++;
    m.chars+=result.items.reduce((sum,row)=>sum+row.text.length,0);
    m.citations=result.items.map(row=>row.id);
    return {...result,readsRemaining:30-m.reads,interrupted:m.state==='interrupted',hasPauses:m.epochs.length>0};
  }
  return {act,query,dispose(){closed=true;for(const m of entries.values())m.worker?.dispose();entries.clear();choices.clear();}};
}
