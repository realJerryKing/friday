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
const fresh=()=>session({title:'课程项目评审 · 合成演练',agenda:['答辩方案']});
type Action='status'|'start'|'pause'|'resume'|'stop';

// The synthetic source follows playback time, not wall time. A paused rehearsal
// freezes the source itself; a real capture pause must instead record a gap.
export function createEngine(now=()=>performance.now()) {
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
  function act(action:Action){
    if(disposed)throw Error('Disposed');
    const t=now();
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
