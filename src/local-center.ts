import {randomUUID} from 'node:crypto';
import {links} from './links.ts';
import {evidence} from './panel-evidence.ts';
import {coverage,reasoningWindow,reasoningRole,intervention} from './facilitate.ts';
import {minutes} from './panel-minutes.ts';
import type {archive} from './archive.ts';
import type {launch} from './supervisor.ts';
import type {listSources} from './sources.ts';
import type {preflight} from '../scripts/preflight.ts';

type Source=Awaited<ReturnType<typeof listSources>>[number];
type Row={id:string;text:string;speaker:string;atMs:number};
type Brief={revision:string;ticket:string;topic:number;through:number;expires:number;epoch:number;state:string;
  selection:ReturnType<ReturnType<typeof reasoningWindow>['select']>;
  packet?:ReturnType<typeof evidence>;card?:{finding:string;question:string;quotes:{id:string;text:string}[];feedback?:'used'|'dismissed'}};
type Plan={goal:string;topics:{title:string;keyword?:string;done?:boolean;budget:number}[];version:number};
function validatePlan(value:unknown):Plan{
  const {goal,topics,version}=(value??{}) as Plan;
  const valid=(s:string,n:number)=>typeof s==='string'&&s.length<=n&&!/[\x00-\x1f\x7f]/.test(s);
  if(!valid(goal,300)||!Array.isArray(topics)||topics.length>40||!Number.isSafeInteger(version)||version<1)reject();
  return {goal,version,topics:topics.map(item=>{
    if(!item||!valid(item.title,240)||!Number.isInteger(item.budget)||item.budget<0||item.budget>1440||
      (item.keyword!==undefined&&!valid(item.keyword,80))||(item.done!==undefined&&typeof item.done!=='boolean'))reject();
    const {title,keyword,done,budget}=item;return {title,keyword,done,budget};
  })};
}
type Item={key:string;rowId:string;kind:'decision'|'task';text:string;owner:string;due:string;done:boolean};
function checkedItem(raw:unknown,rows:Row[]):Item{
  const {key,rowId,kind,text,owner,due,done}=(raw??{}) as Item;
  const line=(s:string,n:number)=>typeof s==='string'&&s.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
  if(typeof key!=='string'||!/^[a-f0-9-]{36}$/.test(key)||typeof rowId!=='string'||rows[Number(rowId)-1]?.id!==rowId||
    !line(text,300)||!text.trim()||!line(owner,60)||typeof done!=='boolean'||typeof due!=='string'||
    (kind!=='decision'&&kind!=='task')||(kind==='decision'&&(due||owner||done)))reject();
  if(due&&(!/^[1-9]\d{3}-\d\d-\d\d$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due))reject();
  return {key,rowId,kind,text:text.trim(),owner:owner.trim(),due,done};
}
function checkedList(raw:unknown,rows:Row[]){
  if(raw===undefined)return [];
  if(!Array.isArray(raw)||raw.length>100)reject();
  const items=raw.map(item=>checkedItem(item,rows));
  if(new Set(items.map(item=>item.key)).size!==items.length)reject();
  return items;
}
type Entry={id:string;sessionId?:string;title:string;mic:boolean;source:string;rehearsal:boolean;startedAt:number;endedAt?:number;
  actions?:Item[];actionVersion?:string;
  plan?:Plan;saved:boolean;saveError:boolean;restored:boolean;historyId?:string;shared?:Set<string>;
  markVersion?:number;brief?:Brief;granted:boolean;reads:number;chars:number;citations:string[];
  state:'connecting'|'streaming'|'paused'|'stopping'|'ended'|'interrupted';notice?:string;
  progress?:number;rows:Row[];marks:Set<string>;epochs:number[];target?:Source;worker?:ReturnType<typeof launch>;levels:{remote:number;mic:number}};
export class PanelError extends Error {}
function reject(message='请求无效，请刷新后重试。'):never {throw new PanelError(message);}
const overlap=(a:Source,b:Source)=>a.pid===b.pid || a.ancestors.includes(b.pid) || b.ancestors.includes(a.pid);

type Store=ReturnType<typeof archive>;
function snapshot(m:Entry){
  const {id,title,sessionId,mic,rehearsal,startedAt,endedAt,state,rows,epochs,reads,chars}=m;
  return {version:1,id,title,sessionId,mic,rehearsal,startedAt,endedAt,state,rows,epochs,reads,chars,marks:[...m.marks],plan:m.plan,actions:m.actions};
}
function restore(raw:unknown):Entry {
  const {version,id,title,sessionId,mic,rehearsal,startedAt,endedAt,state,rows,epochs,reads,chars,marks}=raw as ReturnType<typeof snapshot>;
  const savedPlan=(raw as {plan?:Plan}).plan;
  const safe=(n:number)=>Number.isSafeInteger(n)&&n>=0;
  if(version!==1||typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||typeof title!=='string'||!title.trim()||title.length>60||
    (sessionId!==undefined&&(typeof sessionId!=='string'||!sessionId||sessionId.length>256||/[\s\x00-\x1f\x7f]/.test(sessionId)))||
    typeof mic!=='boolean'||typeof rehearsal!=='boolean'||!safe(startedAt)||(endedAt!==undefined&&!safe(endedAt))||
    !safe(reads)||reads>30||!safe(chars)||chars>3000*reads||!Array.isArray(rows)||rows.length>100000||
    !Array.isArray(epochs)||epochs.length>rows.length+1||epochs.some((n,i)=>!safe(n)||n>rows.length||(i>0&&n<=epochs[i-1]))||
    !Array.isArray(marks)||marks.length>rows.length)throw Error();
  let size=0;
  const clean=rows.map(({id,text,speaker,atMs},i)=>{
    if(String(i+1)!==id||!safe(atMs)||typeof text!=='string'||!text.trim()||text.length>16384||(size+=text.length)>8_000_000||
      !(speaker==='应用音频'||(mic&&speaker==='本机麦克风')))throw Error();
    return {id,text,speaker,atMs};
  });
  if(marks.some(key=>typeof key!=='string'||clean[Number(key)-1]?.id!==key))throw Error();
  const ended=state==='ended'&&endedAt!==undefined;
  const actions=checkedList((raw as {actions?:unknown}).actions,clean);
  return {id,title,sessionId,mic,rehearsal,startedAt,endedAt:endedAt??startedAt+(clean.at(-1)?.atMs??0),state:ended?'ended':'interrupted',
    actions,actionVersion:randomUUID(),
    notice:ended?undefined:'从本地快照恢复；记录可能不完整，未恢复采集。',source:'本机归档',rows:clean,epochs,marks:new Set(marks),
    plan:savedPlan===undefined?undefined:validatePlan(savedPlan),reads,chars,granted:false,citations:[],saved:true,saveError:false,restored:true,levels:{remote:0,mic:0}};
}

export function companion(deps:{launch:typeof launch;listSources:typeof listSources;preflight:typeof preflight;store?:Store;podcastRoot?:()=>string}) {
  const entries=new Map<string,Entry>();
  const choices=new Map<string,{target:Source;expires:number;podcast:boolean}>();
  type Recording={id:string;source:string;state:string;durationMs:number;dir?:string;levels?:unknown;
    remainingSeconds?:number;lowSpace?:boolean;segment?:number;notice?:string};
  let rec:Recording|undefined,recWorker:ReturnType<typeof launch>|undefined,recTarget:Source|undefined;
  let closed=false;
  let store=deps.store;
  let archiveError=false;
  try{
    const history=(store?.load()??[]).map(restore).sort((a,b)=>a.startedAt-b.startedAt);
    for(const m of history){
      if(entries.has(m.id)||(m.sessionId&&history.some(n=>n!==m&&n.sessionId===m.sessionId)))throw Error();
      entries.set(m.id,m);
    }
  }catch{entries.clear();store=undefined;archiveError=true;}
  const pending=new Map<string,ReturnType<typeof setTimeout>>();
  const windows=new WeakMap<Entry,ReturnType<typeof reasoningWindow>>();
  const prompts=new WeakMap<Entry,ReturnType<typeof intervention>>();
  const outdated=new WeakSet<Entry>();
  function reasoning(m:Entry){
    let index=windows.get(m);
    if(!index){
      index=reasoningWindow();
      for(const row of m.rows.slice(Math.max(m.epochs.at(-1)??0,m.rows.length-200)))index.push(row);
      windows.set(m,index);
    }
    return index;
  }
  function cancel(m:Entry){clearTimeout(pending.get(m.id));pending.delete(m.id);}
  function flush(m:Entry){
    cancel(m);
    if(!m.saved||!store)return;
    try{store.save(snapshot(m));m.saveError=false;}catch{m.saveError=true;}
  }
  function schedule(m:Entry){
    if(m.saved&&!pending.has(m.id))pending.set(m.id,setTimeout(()=>flush(m),2500).unref());
  }
  function unlink(m:Entry){m.historyId=undefined;m.shared=undefined;}
  function active(m:Entry){
    const b=m.brief;
    if(b&&(!m.granted||!m.plan||b.expires<=Date.now()||m.epochs.length!==b.epoch||m.state!==b.state))m.brief=undefined;
    return m.brief;
  }
  function forget(m:Entry){
    if(m.saved){
      try{store!.remove(m.id);}catch{reject('未能移除本机副本。请检查存储权限。');}
      cancel(m);m.saved=false;m.saveError=false;m.plan=undefined;m.brief=undefined;prompts.delete(m);outdated.delete(m);
      m.actions=undefined;m.actionVersion=randomUUID();
    }
    for(const other of entries.values())if(other.historyId===m.id)unlink(other);
  }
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
      return {archiveError,...(rec?{podcast:structuredClone(rec)}:{}),meetings:Array.from(entries.values(),entry=>{
        const b=active(entry);
        const {rows,marks,epochs,target,worker,levels,shared,plan,brief,actions,...info}=entry;
        const prompt=entry.state==='streaming'?prompts.get(entry)?.current(Date.now()):undefined;
        const response=entry.state==='streaming'?prompts.get(entry)?.response(Date.now()):undefined;
        return {...info,...(b?{briefRevision:b.revision}:{}),...(response?{response}:{}),...(prompt?{prompt:structuredClone(prompt)}:{}),openTasks:actions?.filter(a=>a.kind==='task'&&!a.done).length??0,briefState:b?.card?b.card.feedback??'ready':b?.packet?'read':b?'waiting':entry.granted&&outdated.has(entry)?'outdated':'',
          levels:{...levels},markCount:marks.size,sharedCount:shared?.size??0,count:rows.length,afterPause:epochs.at(-1)??0};
      }).reverse()};
    }
    if(action==='sources'||action==='podcastSources'){
      exact();
      const podcast=action==='podcastSources';
      const {windowsLocalReady,windowsCaptureReady,offlineRehearsalReady,hints}=deps.preflight();
      let ready=podcast?!!deps.podcastRoot&&windowsCaptureReady:windowsLocalReady,targets:Source[]=[];
      if(ready)try{targets=await discover();}catch{ready=false;hints.push('无法列出音源，请检查音频服务和音源组件。');}
      check();
      for(const [key,c] of choices)if(c.expires<Date.now())choices.delete(key);
      const sources=targets.slice(0,128).map(target=>{
        const token=randomUUID();
        choices.set(token,{target,expires:Date.now()+300_000,podcast});
        return {id:token,name:target.name,active:target.active};
      });
      while(choices.size>512)choices.delete(choices.keys().next().value!);
      return {ready,hints,sources,rehearsalReady:offlineRehearsalReady};
    }
    if(action==='podcastStart'){
      exact('sourceId','recordConsent','mic');
      if(!deps.podcastRoot||!deps.preflight().windowsCaptureReady||args.recordConsent!==true||mic!==true||typeof sourceId!=='string')
        reject('请检查采集组件并单独确认双轨录音授权。');
      const choice=choices.get(sourceId);
      if(!choice?.podcast||choice.expires<Date.now())reject('请刷新录音音源。');
      choices.delete(sourceId);
      const prior=choice.target;
      const target=(await discover()).find(t=>t.pid===prior.pid&&t.started===prior.started&&t.name===prior.name);
      check();
      if(!target)reject('录音目标已改变，请重新确认。');
      if(recWorker)reject('已有录音任务，请先停止。');
      if([...entries.values()].some(m=>m.endedAt===undefined&&m.target&&m.mic&&m.target.pid!==target.pid))
        reject('另一音源正在使用麦克风，请先结束对应转写。');
      const view:Recording={id:randomUUID(),source:target.name,state:'connecting',durationMs:0};
      let normal=false,ended=false;
      function event(e:Record<string,unknown>){
        if(closed||rec!==view||ended)return;
        if(e.kind!=='recording'&&e.kind!=='end')return;
        for(const key of ['durationMs','remainingSeconds','segment'] as const){
          const n=e[key];if(typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)view[key]=n;
        }
        if(typeof e.dir==='string')view.dir=e.dir;
        if(typeof e.lowSpace==='boolean')view.lowSpace=e.lowSpace;
        if(e.kind==='end'){
          ended=true;normal=e.outcome==='stopped';view.state='stopping';view.levels=undefined;
          if(!normal)view.notice=e.reason==='storage'?'写入失败，请检查磁盘和未封存的片段。':
            e.reason==='format'?'双轨格式或时间异常，录音中断。':'录音中断，请检查采集组件、音源、设备与保存目录。';
        }else if(view.state!=='stopping'&&(e.state==='paused'||e.state==='connecting'||e.state==='recording')){
          if(view.state==='pausing'&&e.state!=='paused')return;
          view.state=e.state;view.levels=e.levels;
        }
      }
      function exit(){
        if(closed||rec!==view)return;
        ended=true;view.state=normal?'stopped':'interrupted';view.levels=undefined;
        if(!normal)view.notice??='进程意外退出，请核对录音目录。';
        recWorker=undefined;recTarget=undefined;
      }
      try{
        recWorker=deps.launch({type:'podcast',pid:target.pid,started:target.started,mic:true,recordConsent:true,parent:deps.podcastRoot()},event,exit);
      }catch{reject('无法创建录音目录或启动录音进程。');}
      rec=view;recTarget=target;
      return {id:view.id};
    }
    if(action==='podcastPause'||action==='podcastResume'||action==='podcastStop'){
      exact('id');
      if(!rec||!recWorker||id!==rec.id||rec.state==='stopping')reject('请刷新录音状态。');
      if(action==='podcastPause'&&rec.state==='recording'){rec.state='pausing';recWorker.send('pause');}
      else if(action==='podcastResume'&&rec.state==='paused'){rec.state='connecting';recWorker.send('resume');}
      else if(action==='podcastStop'){rec.state='stopping';recWorker.send('stop');}
      else reject('当前录音状态不支持该操作。');
      return {id:rec.id};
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
        if(!choice||choice.podcast||choice.expires<Date.now())reject('音源选择已过期，请刷新。');
        choices.delete(sourceId);
        const prior=choice.target;
        target=(await discover()).find(t=>t.pid===prior.pid&&t.started===prior.started&&t.name===prior.name);
        check();
        if(!target)reject('应用已退出或重新启动，请重新选择音源。');
      }
      // No await from the resource check through registration: concurrent starts cannot double-book.
      const live=[...entries.values()].filter(m=>m.endedAt===undefined);
      if(target&&mic&&recTarget&&recTarget.pid!==target.pid)reject('另一音源正在录音，请勿混用麦克风。');
      if(live.length>=3)reject('最多同时运行三场会议。');
      if(entries.size>=32)reject('请先导出并移除不再需要的会议。');
      if(target)for(const other of live){
        if(other.target&&mic&&other.mic)reject('麦克风已由另一场会议占用。');
        if(other.target&&overlap(target,other.target))reject('音源进程树重叠，请选择独立应用。');
      }
      const m:Entry={id:randomUUID(),title:title.trim(),mic,source:target?.name??'离线样本',target,rehearsal,
        granted:false,reads:0,chars:0,citations:[],saved:false,restored:false,saveError:false,
        startedAt:Date.now(),state:'connecting',rows:[],epochs:[],marks:new Set(),levels:{remote:0,mic:0}};
      let normal=false,chars=0;
      entries.set(m.id,m);
      function event(e:Record<string,unknown>){
        if(closed||m.endedAt!==undefined)return;
        if(e.kind==='state'&&m.state!=='stopping'&&(e.state==='connecting'||e.state==='streaming'||e.state==='paused')){
          m.state=e.state;
          if(e.state!=='streaming'){prompts.delete(m);m.brief=undefined;outdated.delete(m);}
          if(e.state==='paused'&&m.epochs.at(-1)!==m.rows.length)m.epochs.push(m.rows.length);
          if(e.state!=='streaming')m.levels={remote:0,mic:0};
          if(e.state==='paused'){windows.delete(m);flush(m);}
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
          const row={id:String(m.rows.length+1),text,speaker,atMs};
          reasoning(m).push(row);
          m.rows.push(row);
          const now=Date.now();
          const coach=m.state==='streaming'?prompts.get(m)??intervention(m.plan,m.startedAt):undefined;
          if(coach){prompts.set(m,coach);coach.push(row,now);}
          const b=active(m);
          if(b&&m.plan){
            const topic=m.plan.topics[b.topic];
            const term=topic.keyword?.trim()||topic.title;
            const changed=/更正|说错|撤回|收回|改口|纠正|作废|不算数|已经回答|这回答了我的问题|我的问题已经得到解答|这个问题(?:已经)?解决了|下一个议题|下一题|换个话题|刚才.{0,10}有误|\b(?:retract|correction|next topic)\b/i.test(text);
            const relevant=coverage([row],term).count>0;
            const response=coach?.response(now);
            const implicit=response?.inferred&&response.ids.at(-1)===row.id&&coverage([m.rows[Number(response.ids[0])-1]],term).count>0;
            const prompt=coach?.current(now);
            const superseded=prompt?.ids.at(-1)===row.id&&(b.card
              ?b.card.quotes.some(q=>prompt.ids.includes(q.id))
              :prompt.ids.some(id=>Number(id)<=b.through&&coverage([m.rows[Number(id)-1]],term).count>0));
            if(changed||implicit||superseded||(relevant&&reasoningRole(text)!=='question')){
              m.brief=undefined;outdated.add(m);
            }
          }
          schedule(m);
        }else if(e.kind==='recovery'&&typeof e.notice==='string')m.notice=e.notice;
        else if(e.kind==='end'){normal=e.outcome==='stopped';m.state='stopping';}
      }
      function exit(){
        if(closed||m.endedAt!==undefined)return;
        m.endedAt=Date.now();m.state=normal?'ended':'interrupted';m.levels={remote:0,mic:0};m.worker=undefined;
        if(!normal)m.notice??='本地识别意外中断，请核对音源、模型与授权后重新开始。';
        flush(m);
      }
      try{m.worker=deps.launch(target?{type:'start',pid:target.pid,started:target.started,mic}:{type:'rehearse',mic},event,exit);}
      catch{entries.delete(m.id);reject('无法启动本地识别进程。');}
      return {id:m.id};
    }
    const m=typeof id==='string'?entries.get(id):undefined;
    if(!m)reject('会议不存在。');
    if(action==='dismissPrompt'){
      exact('id','through');const coach=prompts.get(m);
      if(!coach||m.state!=='streaming'||typeof args.through!=='string'||coach.current(Date.now())?.ids.at(-1)!==args.through)reject();
      coach.clear();return {};
    }
    // A UI association only: never grant an agent permission to read the transcript.
    // Keep it through worker exit, so even a short rehearsal can finish before navigation.
    if(action==='bind'){
      exact('id','sessionId');
      const session=args.sessionId;
      if(typeof session!=='string'||!session||session.length>256||/[\s\x00-\x1f\x7f]/.test(session))reject();
      if((m.sessionId && m.sessionId!==session)||[...entries.values()].some(other=>other!==m&&other.sessionId===session))
        reject('会议或对话已绑定，请刷新后重试。');
      m.sessionId=session;flush(m);
      return {id:m.id};
    }
    if(action==='permission'){
      exact('id','sessionId','enabled');
      if(!m.sessionId||m.sessionId!==args.sessionId||typeof args.enabled!=='boolean')reject();
      if(args.enabled && m.reads>=30)reject('本场读取次数已用完。');
      m.granted=args.enabled;
      if(!m.granted){m.citations=[];m.brief=undefined;outdated.delete(m);unlink(m);}
      return {};
    }
    if(action==='persist'){
      exact('id','enabled');
      if(typeof args.enabled!=='boolean')reject();
      if(!args.enabled){forget(m);return {};}
      if(!store)reject('本机存储不可用，请检查配置目录与归档文件。');
      const prior=m.saved;m.saved=true;flush(m);
      if(m.saveError){m.saved=prior;reject('本机保存失败，请检查磁盘与权限。');}
      return {};
    }
    if(action==='readActions'){
      exact('id');return {version:m.actionVersion??'',items:structuredClone(m.actions??[])};
    }
    if(action==='editAction'){
      exact('id','version','key','item');
      const {key,item}=args;
      if(args.version!==(m.actionVersion??''))reject('清单已变化，请重新打开后核对。');
      const items=[...m.actions??[]];
      const index=items.findIndex(i=>i.key===key);
      if(key!==null&&index<0)reject();
      if(item===null){
        if(index<0)reject();
        items.splice(index,1);
      }else{
        if(!item||typeof item!=='object'||Object.keys(item).some(k=>!['rowId','kind','text','owner','due','done'].includes(k)))reject();
        const next=checkedItem({...item,key:key??randomUUID()},m.rows);
        if(index<0){if(items.length>=100)reject('每场最多 100 项。');items.push(next);}
        else items[index]=next;
      }
      const previous=m.actions;
      m.actions=items;flush(m);
      if(m.saveError){m.actions=previous;reject('未能保存清单，已回退。');}
      m.actionVersion=randomUUID();return {};
    }
    if(action==='readPlan'){exact('id');return {plan:m.plan?structuredClone(m.plan):null};}
    if(action==='authorizeTopic'){
      exact('id','sessionId','version','topic');
      const index=args.topic;
      if(!m.granted||!m.sessionId||args.sessionId!==m.sessionId||!m.plan||args.version!==m.plan.version||
        typeof index!=='number'||!Number.isInteger(index)||!m.plan.topics[index]?.title.trim()||m.reads>=30||!m.rows.length||
        !['streaming','ended','interrupted'].includes(m.state))reject('请确认授权、发言和最新议程。');
      if(active(m))reject('已有有效主持卡，请先清除或等待到期。');
      if(m.epochs.at(-1)===m.rows.length)reject('恢复后尚无新发言。');
      const topic=m.plan.topics[index];
      const selection=reasoning(m).select(topic.keyword?.trim()||topic.title);
      outdated.delete(m);
      m.brief={topic:index,selection,revision:randomUUID(),ticket:randomUUID(),through:m.rows.length,expires:Date.now()+300000,epoch:m.epochs.length,state:m.state};
      return {};
    }
    if(action==='strategyView'||action==='strategyFeedback'){
      const b=active(m);
      if(!m.granted||!m.sessionId||args.sessionId!==m.sessionId)reject();
      if(action==='strategyFeedback'){
        exact('id','sessionId','ticket','feedback');
        if(!b||args.ticket!==b.ticket)reject();
        if(args.feedback==='clear'){m.brief=undefined;return {};}
        if(!b.card||b.card.feedback||!(args.feedback==='used'||args.feedback==='dismissed'))reject();
        b.card.feedback=args.feedback;
      }else exact('id','sessionId');
      return {view:b?structuredClone({revision:b.revision,ticket:b.ticket,topic:m.plan!.topics[b.topic].title,through:b.through,expires:b.expires,card:b.card}):null};
    }
    if(action==='savePlan'){
      exact('id','plan');const next=validatePlan(args.plan);
      if(!m.saved||!store||next.version!==(m.plan?.version??0)+1)reject('请先保存本场会议，或重新读取最新议程。');
      const old=m.plan;m.plan=next;flush(m);
      if(m.saveError){m.plan=old;reject('本机保存失败。');}
      prompts.delete(m);
      outdated.delete(m);
      m.brief=undefined;
      return {version:next.version};
    }
    if(action==='minutes'){exact('id');return {items:minutes(m.rows,m.epochs)};}
    if(action==='share'){
      exact('id','sessionId','historyId');
      if(!m.granted||!m.sessionId||args.sessionId!==m.sessionId)reject();
      if(args.historyId===null){unlink(m);return {};}
      const other=typeof args.historyId==='string'?entries.get(args.historyId):undefined;
      if(!other||other===m||!other.saved||!other.endedAt||!other.marks.size)reject();
      m.historyId=other.id;m.shared=new Set(other.marks);return {};
    }
    if(action==='followUp'){
      exact('id','historyId','version','markVersion');
      const prev=typeof args.historyId==='string'?entries.get(args.historyId):undefined;
      if(!prev||prev===m||!prev.saved||!prev.endedAt||prev.endedAt>m.startedAt||prev.saveError||
        args.version!==(prev.actionVersion??'')||args.markVersion!==(prev.markVersion??0))reject();
      const tasks=(prev.actions??[]).filter(a=>a.kind==='task'&&!a.done).map(({rowId,text,owner,due})=>({rowId,text,owner,due}));
      const questions=prev.rows.filter(r=>prev.marks.has(r.id)&&/[?？]|如何|能否|为什么|怎么办/u.test(r.text));
      return {tasks,total:questions.length,questions:questions.slice(-8).map(r=>({rowId:r.id,text:r.text.length>300?r.text.slice(0,300)+'…':r.text}))};
    }
    if(action==='compareMarked'){
      exact('id','historyId','term','version');
      const other=typeof args.historyId==='string'?entries.get(args.historyId):undefined;
      const term=args.term;
      if(!other||other===m||!other.saved||!other.endedAt||!other.marks.size||args.version!==(other.markVersion??0)||
        typeof term!=='string'||!term.trim()||term.length>80)reject();
      const marked=other.rows.filter(r=>other.marks.has(r.id));
      const {hits,count}=coverage(marked,term);
      return {total:marked.length,count,items:hits.map(r=>({id:r.id,atMs:r.atMs,text:r.text.slice(0,500),truncated:r.text.length>500}))};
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
      m.markVersion=(m.markVersion??0)+1;
      if(!m.marks.has(rowId))for(const entry of entries.values())if(entry.historyId===id){
        entry.shared?.delete(rowId);if(!entry.shared?.size)unlink(entry);
      }
      flush(m);
      return {};
    }
    exact('id');
    if(action==='delete'&&m.endedAt!==undefined){forget(m);entries.delete(m.id);return {};}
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
    const b=active(m);
    if(args?.action==='suggest'){
      if(!b?.packet||b.card||b.ticket!==args.ticket||Object.keys(args).some(k=>!['action','ticket','finding','question','quotes'].includes(k)))reject();
      const {finding,question,quotes}=args;
      const clean=(s:unknown,n:number):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=n&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
      if(!clean(finding,300)||!clean(question,180)||!Array.isArray(quotes)||!quotes.length||quotes.length>3)reject();
      const seen=new Set<string>();
      const checked=Array.from(quotes,q=>{
        const {id,text}=q??{};
        const row=b.packet!.items.find(r=>r.id===id);
        if(!row||seen.has(id)||!clean(text,120)||text.trim().length<Math.min(4,row.text.trim().length)||!row.text.includes(text))reject('请逐字引用本次 strategy 返回的不同发言。');
        seen.add(id);return {id,text};
      });
      const coach=prompts.get(m),prompt=coach?.current(Date.now());
      if(prompt?.ids.some(id=>seen.has(id))){
        if(Number(prompt.ids.at(-1))>b.through){m.brief=undefined;outdated.add(m);reject('已有更新的追问依据，请重新核对。');}
        coach?.clear();
      }
      b.card={finding,question,quotes:checked};b.packet=undefined;
      return {items:[],scope:'submitted',through:b.through,newLines:m.rows.length-b.through};
    }
    if(m.reads>=30)reject('本场读取次数已用完。');
    if(args?.action==='strategy'){
      if(!b||b.packet||b.card||!m.plan||Object.keys(args).length!==1)reject('请在右栏重新授权单个议题。');
      const topic=m.plan.topics[b.topic];
      const start=Math.max(m.epochs.at(-1)??0,b.through-200);
      const rows=m.rows.slice(start,b.through);
      const {selected,related}=b.selection;
      const packet=evidence(rows,selected,[],{action:'marked'});
      if(!packet.items.length)reject('当前连续片段没有证据。');
      packet.truncated ||= packet.items.length<b.through;
      b.packet=packet;m.reads++;m.citations=packet.items.map(r=>r.id);
      m.chars+=packet.items.reduce((sum,r)=>sum+r.text.length,0);
      flush(m);if(m.saveError){m.granted=false;m.brief=undefined;unlink(m);reject('读取计数保存失败，已撤销授权。');}
      return {...structuredClone(packet),scope:'strategy',ticket:b.ticket,goal:m.plan.goal,topic:topic.title,through:b.through,
        related:m.citations.filter(id=>related.has(id)),hasPauses:!!m.epochs.length,interrupted:m.state==='interrupted',readsRemaining:30-m.reads,
        guidance:'目标和议题仅为背景。related 是词组线索。以下角色仅按返回文字猜测：'+packet.items.map(r=>`#${r.id}:${reasoningRole(r.text)}`).join('、')+
          '。先核对更正和反例，再比较观点的适用条件、论据和未回答部分。finding 写明观察、不确定性及为何追问、换角度或收尾；question 给一句可直接说的主持问题。比较两条发言时逐条引用。不能从缺少摘录推断无人回答，不推断身份。证据不足时不提交。'};
    }
    const history=args?.action==='history';
    const source=history?entries.get(m.historyId??''):m;
    if(!source||(history&&(!source.saved||!m.shared?.size||Object.keys(args).some(k=>k!=='action'&&k!=='limit'))))reject('没有可读取的历史标记。');
    const result=history?evidence(source.rows,m.shared!,source.epochs,{...args,action:'marked'}):evidence(m.rows,m.marks,m.epochs,args);
    m.reads++;
    m.chars+=result.items.reduce((sum,row)=>sum+row.text.length,0);
    m.citations=history?[]:result.items.map(row=>row.id);
    if(m.saved){flush(m);if(m.saveError){m.granted=false;m.brief=undefined;unlink(m);reject('读取计数保存失败，已撤销授权。');}}
    return {...result,scope:history?'history':'current',readsRemaining:30-m.reads,interrupted:source.state==='interrupted',hasPauses:source.epochs.length>0};
  }
  return {act,query,dispose(){closed=true;recWorker?.send('stop');for(const m of entries.values()){if(pending.has(m.id))flush(m);m.worker?.dispose();}entries.clear();choices.clear();}};
}
