import {session} from './meeting.ts';
import {review} from './review.ts';

const dialogue=[
  ['主持人','课程项目如何验证个人贡献？'],
  ['助教','我建议结合课程项目的提交记录和现场演示，核对个人贡献。'],
  ['学生代表','如果用 AI 生成了测试代码，答辩还要展示什么？'],
  ['助教','答辩可以现场修改测试代码，解释为什么选择这些边界条件。'],
  ['主持人','现场演示需要多长时间？'],
  ['学生代表','现场演示建议五分钟，另外预留三分钟给同学提问。'],
];
const step=5000;
const course={id:'course',title:'课程项目评审 · 合成演练',topic:'答辩方案',dialogue};
const scripts=[course,
  {id:'riscv',title:'RISC-V 开发板联调 · 合成演练',topic:'开发板验证',dialogue:[
    ['硬件工程师','开发板上电后如何检查串口输出？'],
    ['固件工程师','串口输出先看启动日志，再核对波特率。'],
    ['测试工程师','中断测试需要覆盖哪些外设？'],
    ['固件工程师','中断测试先覆盖定时器和按键。'],
    ['硬件工程师','功耗数据要在什么时候采集？'],
    ['测试工程师','功耗数据分别在空闲和满载时采集。'],
  ]},
  {id:'community',title:'社区读书会筹备 · 合成演练',topic:'活动分工',dialogue:[
    ['组织者','读书会的场地能容纳多少人？'],
    ['志愿者','图书馆二楼的场地能容纳三十人。'],
    ['领读人','报名通道何时关闭？'],
    ['组织者','报名通道周五晚上八点关闭。'],
    ['志愿者','分组讨论要准备什么材料？'],
    ['领读人','分组讨论每桌准备一套问题卡和便签。'],
  ]},
];
type Action='status'|'start'|'pause'|'resume'|'stop';

export function createEngine(now=()=>performance.now()) {
  const engine=playback(course);
  return {act:(action:Action)=>engine.act(action,now()),dispose:engine.dispose};
}

export function createManager(now=()=>performance.now()) {
  const engines=scripts.map(script=>({id:script.id,title:script.title,engine:playback(script)}));
  function act(action:Action,id?:string){
    if((id!==undefined||action!=='status')&&!engines.some(m=>m.id===id))throw Error('Unknown rehearsal id');
    const t=now();
    return {meetings:engines.map(m=>({id:m.id,title:m.title,...m.engine.act(m.id===id?action:'status',t)}))};
  }
  return {act,dispose(){for(const m of engines)m.engine.dispose();}};
}

// The synthetic source follows playback time, not wall time. A paused rehearsal
// freezes the source itself; a real capture pause must instead record a gap.
function playback({title,topic,dialogue}:typeof course) {
  const fresh=()=>session({title,agenda:[topic]});
  let core=fresh(),cursor=0,elapsedMs=0,origin=0,disposed=false;
  let state:'idle'|'running'|'paused'|'ended'='idle';
  function advance(t:number){
    if(state!=='running')return;
    elapsedMs=Math.min(step*dialogue.length,Math.max(elapsedMs,Math.floor(t-origin)));
    while(cursor<dialogue.length && cursor*step<=elapsedMs){
      const [speaker,text]=dialogue[cursor];
      const id=`s${cursor+1}`;
      core.accept({type:'speech',id,segment:id,revision:1,atMs:cursor*step,speaker,text});
      cursor++;
    }
    if(elapsedMs===step*dialogue.length)state='ended';
  }
  function act(action:Action,t:number){
    if(disposed)throw Error('Disposed');
    advance(t);
    switch(action){
      case 'start':
        if(state==='idle'||state==='ended'){
          core=fresh();cursor=elapsedMs=0;origin=t;state='running';advance(t);
        }
        break;
      case 'pause': if(state==='running')state='paused';break;
      case 'resume': if(state==='paused'){origin=t-elapsedMs;state='running';}break;
      case 'stop': if(state==='running'||state==='paused')state='ended';break;
      case 'status': break;
      default: throw Error('Unknown rehearsal action');
    }
    const view=core.snapshot().shared;
    const rows=view.rows.map(({segment:id,text,speaker,atMs})=>({id,text,speaker,atMs}));
    const notes=review(view).items.map(({question,questionText,response})=>({
      text:questionText+(response?' · 有相关发言，待确认':' · 暂未匹配相关发言'),
      refs:response?[question.segment,response.segment]:[question.segment],
    }));
    return {state,elapsedMs,rows,notes,...(state==='running'?{nextMs:cursor*step-elapsedMs}:{})};
  }
  return {act,dispose(){disposed=true;core=fresh();}};
}
