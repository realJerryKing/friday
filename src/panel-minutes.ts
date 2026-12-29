import {links} from './links.ts';

type Row = {id:string; text:string; speaker:string; atMs:number};
type Kind = 'decision'|'task'|'dispute'|'question';
type Item = {kind:Kind; id:string; text:string};

function statement(s:string):Kind|undefined {
  // Check the complete utterance, including qualifications beyond the excerpt.
  if (/[?？]|[吗呢吧][。！!]*$|请问|是否|能否|有没有|要不要|是不是|能不能|谁|哪|如何|怎么|何时|什么|如果|假如|除非|可能|也许|建议|提议|考虑|暂定|待定|打算|希望|取消|撤回|作废/u.test(s)) return;
  if (/不同意|不赞成|不认同|反对|有异议|有分歧|存在分歧|意见不一|没谈拢|保留意见|有不同看法/u.test(s) &&
      !/(?:不|没|无|未|并非|没有|无人|消除|解决).{0,6}(?:不同意|不赞成|不认同|反对|异议|分歧|不同看法|保留意见)|意见一致|(?:分歧|异议).{0,6}(?:消除|解决|不存在)/u.test(s)) return 'dispute';
  if (/没|未(?!来)|并非|无需|无须|别让|尚待|再说|算了/u.test(s)) return;
  if (/^(?:(?:我们|大家|会议|团队|本次会议)?(?:已经|已|最终|正式|一致)*决定(?!权|性|因素|书|于)|决议[：:]|就这么定|那就定|就按.+执行|一致通过|最终确定)/u.test(s) &&
      !/不再算|不算|不是|不确定|不做决定/u.test(s)) return 'decision';
  if (/不|无待办|已经|已完成|已提交|已交付|已处理|已关闭|结束了/u.test(s)) return;
  if (/待办[：:](?!无|暂无)|由.{1,32}负责(?!人)|我(?:来(?!自|到|了|说|看|讲)|负责|承诺)|请.{0,40}(?:确认|跟进|提交|完成|整理|核对|补充|更新)|我(?:会|将|今天|明天|下周|会后).{0,16}(?:确认|跟进|提交|完成|整理|交付|发送|补充|更新|发给|联系)/u.test(s)) return 'task';
}

export function minutes(rows:readonly Row[], epochs:readonly number[]):Item[] {
  // Pause offsets are insertion indices, not timestamps. A linked reply never
  // changes the status or wording of a question in the minutes.
  let epoch = 0;
  const ordered = rows.map((r,i)=>{
    while (epoch < epochs.length && epochs[epoch] <= i) epoch++;
    return {...r,segment:r.id,revision:1,topic:String(epoch)};
  }).sort((a,b)=>a.atMs-b.atMs);
  const questions = new Set(links({rows:ordered,gaps:[]}).map(q=>q.question.segment));
  const counts = {decision:0,task:0,dispute:0,question:0};
  const items:Item[] = [];
  for (let i=ordered.length-1; i>=0 && items.length<32; i--) {
    const {id,text} = ordered[i];
    const kind = questions.has(id) ? 'question' : statement(text.replace(/\s+/gu,''));
    if (!kind || counts[kind] >= 8) continue;
    counts[kind]++;
    items.push({kind,id,text:text.slice(0,240).replace(/[\uD800-\uDBFF]$/u,'')});
  }
  return items;
}
