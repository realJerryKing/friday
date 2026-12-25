import type {DiscussionView} from './discussion.ts';
import {links} from './links.ts';

export function review(view:DiscussionView) {
  const matches=links(view);
  const wanted=new Set(matches.flatMap(m=>[m.question.segment,m.response?.segment]));
  const selected=new Map(view.rows.filter(r=>wanted.has(r.segment)).map(r=>[r.segment,r]));
  const items=matches.map(({question,response,terms},i)=>({
    index:i+1, question, questionText:selected.get(question.segment)!.text,
    response, responseText:response && selected.get(response.segment)!.text, terms,
    prompt:response ? '这段发言回应了原问题的哪一部分？还有什么条件需要确认？' : '是否需要请提问人确认，或补充回应？',
  }));
  return {kind:'review',source:'local',items,evidence:matches.map(m=>m.question),
    notice:'最近至多八个疑问，按共同关键词查找后续发言。匹配不代表已解决，未匹配也不代表无人回应。用 /follow 序号回看提问后的讨论。'};
}
