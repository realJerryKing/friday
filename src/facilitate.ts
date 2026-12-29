import {parseAgenda} from '../vendor/live-meeting/agenda.mjs';
type Row={id:string;text:string;atMs:number};
export function planTopics(text:string,name:string){
  const {entries,warnings}=parseAgenda(text,name);
  if(warnings.length||!entries.length||entries.length>40)throw Error();
  return entries.map(({topic,startMin,endMin,speaker})=>({title:topic||speaker||'—',
    budget:startMin!==null&&endMin>startMin?endMin-startMin:0}));
}
export function evidenceHits(rows:readonly Row[],term:string){
  const needle=term.trim().toLowerCase();
  if(!needle)return [];
  const hits:Row[]=[];
  for(const row of rows)if(row.text.toLowerCase().includes(needle)){
    hits.push(row);if(hits.length===3)break;
  }
  return hits;
}
export function allocation(budgets:number[],done:boolean[],elapsedMs:number){
  const total=budgets.reduce((a,b)=>a+b,0);
  const left=Math.max(0,total-Math.floor(elapsedMs/60000));
  const pending=budgets.reduce((s,n,i)=>s+(done[i]?0:n),0);
  let weight=0;
  return {left,shares:budgets.map((n,i)=>{
    if(done[i]||!pending)return 0;
    const before=weight;weight+=n;
    return Math.floor(left*weight/pending)-Math.floor(left*before/pending);
  })};
}
