import {parseAgenda} from '../vendor/live-meeting/agenda.mjs';
type Row={id:string;text:string;atMs:number};
export function participation(rows:readonly Row[],labels:ReadonlyMap<string,string>){
  const groups=new Map<string,{count:number;last:Row}>();
  for(const row of rows){
    const alias=labels.get(row.id)??'';
    const old=groups.get(alias);
    groups.set(alias,{count:(old?.count??0)+1,last:old&&old.last.atMs>row.atMs?old.last:row});
  }
  return Array.from(groups,([alias,group])=>({alias,...group}));
}
const concepts=[['读研','研究生','考研','读硕士'],['就业','求职','找工作','招聘'],['项目经验','实践机会','工程实践','项目经历'],['人工智能','大模型','ai'],['芯片验证','硬件验证','芯片测试'],['本科生','大学生','本科阶段']];
const norm=(s:string)=>s.normalize('NFKC').toLowerCase();
const contains=(s:string,k:string)=>k==='ai'?/(?:^|[^a-z0-9])ai(?![a-z0-9])/.test(s):s.includes(k);
export function coverage(rows:readonly Row[],term:string){
  const key=norm(term.trim());
  const groups=concepts.filter(group=>group.some(k=>contains(key,k)));
  const hits:Row[]=[];
  let count=0,dispute:Row|undefined,decision:Row|undefined,question:Row|undefined;
  if(key)for(const row of rows){
    const s=norm(row.text);
    if(!contains(s,key)&&!groups.some(group=>group.some(k=>contains(s,k))))continue;
    if(/(?:没有|还没|尚未|暂不|不再|未曾).{0,5}(?:讨论|谈及|提到|涉及)/u.test(s))continue;
    count++;if(hits.length<3)hits.push(row);
    if(/[?？]|如何|能否|为什么|怎么办/u.test(s))question=row;
    else if(/不同意|我反对|有分歧|不赞成/u.test(s)&&!/没有分歧|并非不同意|不是不同意/.test(s))dispute=row;
    else if(/^(我们|大家|会议)?(一致|最终|已)?(决定|确定|通过了)/u.test(s.trim()))decision=row;
  }
  const focus=dispute??question??decision;
  if(focus&&!hits.includes(focus))hits[2]=focus;
  const stage=dispute?'dispute':decision?'decision':count>=4?'repeated':count>=2?'initial':count?'mention':'none';
  return {hits,count,stage,cue:dispute?'compare':question?'ask':decision?'verify':count?'example':'invite',focus};
}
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
