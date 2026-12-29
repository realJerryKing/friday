import {parseAgenda} from '../vendor/live-meeting/agenda.mjs';
type Row={id:string;text:string;atMs:number};
// Evidence of a response, never an inference that the original asker agrees.
function responseTrail(term?:string){
  type Phase='asked'|'reply'|'supported'|'disputed'|'acknowledged';
  let q:Row|undefined,topic='',seen=0,phase:Phase='asked',ids:string[]=[];
  let inferred=false;
  function reset(){q=undefined;ids=[];inferred=false;}
  function view(now:number){
    if(q&&now-seen>=120000)reset();
    return q?{phase,ids:[...ids],expires:seen+120000,...(inferred?{inferred:true}:{})}:undefined;
  }
  function push(row:Row,now:number,unambiguous:boolean){
    view(now);
    const s=row.text.trim();
    if(/更正|撤回|收回|纠正|说错|改口|作废|刚才.{0,10}有误|换个话题|下一题|下一个议题/.test(s))return reset();
    if(q&&(row.atMs-q.atMs>=120000||Number(row.id)-Number(q.id)>8))reset();
    if(s.length>300||q&&row.atMs<q.atMs)return;
    const role=reasoningRole(s);
    if(role==='question'){
      reset();
      const key=term||concepts.find(g=>g.some(k=>contains(norm(s),k)))?.[0];
      if(!key||!coverage([row],key).count)return;
      q=row;topic=key;seen=now;phase='asked';ids=[row.id];return;
    }
    if(!q)return;
    // Omitted subject: one narrow decision criterion, not a general adjacency rule.
    if(unambiguous&&phase==='asked'&&Number(row.id)===Number(q.id)+1&&
       now-seen<=15000&&row.atMs-q.atMs<=15000&&questionKey(norm(q.text.trim()))==='grad:value'&&
       /^(?:我建议|我的建议是)(?:先)?(?:算算|算一下|考虑一下|评估一下)(?:时间|机会)成本[。！!]*$/.test(s)){
      inferred=true;phase='reply';ids.push(row.id);return;
    }
    if(/^(?:谢谢[，, ]*)?(?:这个问题已经解决了|这个问题解决了|这回答了我的问题|我的问题已经得到解答)[。！!]*$/.test(s)){
      if((phase==='reply'||phase==='supported')&&Number(row.id)===Number(ids.at(-1))+1){phase='acknowledged';ids.push(row.id);}
      return;
    }
    if(!coverage([row],topic).count||/不是不同意|并非不同意|没有分歧|没有异议|不反对|假如|据说|“|「/.test(s))return;
    if(/不同意|我反对|我有异议|存在分歧|\bdisagree\b/i.test(s)){
      if(phase!=='disputed'){phase='disputed';ids.push(row.id);}
    }else if((phase==='asked'||phase==='reply')&&role==='basis'){
      phase='supported';ids.push(row.id);
    }else if(phase==='asked'&&role==='position'){
      phase='reply';ids.push(row.id);
    }
  }
  return {push,view};
}
// Single private prompt, keyed by source lines. No transcript in the output.
export function intervention(plan?:{goal:string;topics:{title:string;keyword?:string;done?:boolean;budget:number}[]},startedAt?:number){
  type Cue={kind:'stages'|'premise'|'repeat'|'basis'|'contrast'|'criteria'|'partnership'|'practice';ids:string[];expires:number;inferred?:boolean};
  const focus=plan?.topics.find(t=>!t.done&&t.title.trim());
  const term=focus?.keyword?.trim()||focus?.title.trim();
  const minutes=plan?.topics.reduce((sum,t)=>sum+t.budget,0)??0;
  const cutoff=minutes>0?(minutes-2)*60000:Infinity;
  const goal=plan?.goal??'';
  const angles=([['criteria',/评价机制|评价偏差|筛选标准|招聘公平/],['partnership',/校企合作|产教融合/],['practice',/学习方向|培养能力|学生成长/]] as const).filter(([,pattern])=>pattern.test(goal));
  let elapsed=0;
  let recent:Row[]=[],cue:Cue|undefined,last=-Infinity;
  // Only revisit older evidence on an explicit return. Never replay a whole transcript.
  const anchors=new Map<string,{row:Row;seen:number}>();
  function clear(){recent=[];cue=undefined;anchors.clear();}
  function current(now:number){
    if(cue&&now>=cue.expires)clear();
    return cue;
  }
  function push(row:Row,now:number){
    current(now);
    // Media can run ahead in rehearsal or lag behind a quiet room. Respect both clocks.
    elapsed=Math.max(elapsed,row.atMs);
    const remaining=cutoff-Math.max(elapsed,startedAt===undefined?0:now-startedAt);
    if((plan?.topics.length&&!term)||remaining<=0)return clear();
    const raw=row.text.trim();
    if(/更正|撤回|说错|收回|纠正|改口|作废|不算数|刚才.{0,10}有误|已经回答|解释一下|换个话题|下一题|下一个议题|分别是|两个阶段|不同阶段|我明白了|这个问题(?:已经)?解决了|这回答了我的问题|我的问题已经得到解答|并不矛盾|区别在于|我补充|因为/.test(raw))return clear();
    const s=raw.replace(/^(?:回到刚才的问题|回到刚才|回到前面的问题|接着刚才的话题|再回到这个问题)[，,：: ]+/u,'');
    const returning=s!==raw;
    if(cue){
      // A possible answer is sufficient to withdraw, never to mark resolved.
      if(!/^(嗯+|好|好的|继续|谢谢)[。！!]*$/.test(s))clear();
      return;
    }
    if(now-last<60000||s.length>300||elapsed-row.atMs>120000)return;
    if(/(?:初筛|筛简历|招聘|录用|面试).{0,12}(?:不看|不再|不会|并非|不考虑|不重视|不主要看|没有要求)/.test(s))return clear();
    for(const [key,a] of anchors)if(Math.max(now-a.seen,elapsed-a.row.atMs)>600000)anchors.delete(key);
    const candidate=returning?{...row,text:s}:row;
    recent=recent.filter(r=>row.atMs>=r.atMs&&row.atMs-r.atMs<=120000).slice(-7);
    function offer(kind:Cue['kind'],prior:Row){
      if(term&&!coverage([prior,row],term).count&&!(kind==='stages'&&/招聘|初筛|录用|求职/.test(term)))return;
      if(kind==='stages'&&angles.length===1)kind=angles[0][0];
      let ids=[prior.id,row.id],inferred=false;
      if(kind==='repeat'){
        const prev=trail.find(prior.id,now);
        if(prev?.ids[0]===prior.id){
          if(prev.phase==='supported'||prev.phase==='acknowledged')return clear();
          if(prev.phase==='reply'||prev.phase==='disputed'){
            if(row.atMs-prior.atMs>=120000||Number(row.id)-Number(prior.id)>8)return clear();
            kind=prev.phase==='reply'?'basis':'contrast';
            ids=[...prev.ids,row.id];
            inferred=!!prev.inferred;
          }
        }
      }
      cue={kind,ids,expires:now+Math.min(45000,remaining),...(inferred?{inferred:true}:{})};last=now;recent=[];anchors.clear();
    }
    const hiring=/(招聘|招人|录用|面试).{0,16}(看重|主要看|更看|优先看|重视).{0,8}(项目|作品)/;
    const screening=/(初筛|筛简历|简历筛选).{0,12}(看重|优先|先看|主要看|考虑).{0,8}(院校|学校|学历)/;
    const assertive=(t:string)=>!/[?？“”「」『』"‘’]|听说|据说|据传|传闻|转述|引用|有人说|是否|并非|不|没|假如|吗|比如|不是|分别/.test(t);
    const pool=[...recent].reverse();
    if(returning)for(const {row:r} of [...anchors.values()].reverse()){
      if(r.atMs<=row.atMs&&!pool.includes(r))pool.push(r);
    }
    for(const prior of pool){
      if(assertive(s)&&assertive(prior.text)&&((hiring.test(prior.text)&&screening.test(s))||(screening.test(prior.text)&&hiring.test(s))))return offer('stages',prior);
      const term=concepts.find(g=>g.some(k=>contains(norm(s),k))&&g.some(k=>contains(norm(prior.text),k)))?.[0];
      if(!term)continue;
      const hit=discussionClues([prior,candidate],term,0).find(c=>c.kind!=='branch');
      if(hit&&hit.kind!=='branch')return offer(hit.kind,prior);
    }
    recent.push(candidate);
    const topic=concepts.findIndex(g=>g.some(k=>contains(norm(s),k)));
    const key=assertive(s)&&hiring.test(s)?'hire':assertive(s)&&screening.test(s)?'screen':
      topic<0?'':reasoningRole(s)==='question'?`q${topic}`:
      /^(如果|假如|对于|针对|当|在).{2,36}[，, ]/.test(s)?`p${topic}`:'';
    if(key){anchors.delete(key);anchors.set(key,{row:candidate,seen:now});}
  }
  const trail=parallelResponses(term);
  return {push(row:Row,now:number){
    // Compare a repeated question with the previous trail before replacing it.
    push(row,now);
    const after=(!plan?.topics.length||term)?trail.push(row,now):undefined;
    if(after&&after.phase!=='asked'){
      if(after.phase==='supported'||after.phase==='acknowledged')recent=recent.filter(r=>r.id!==after.ids[0]);
      for(const [key,a] of anchors)if(a.row.id===after.ids[0])anchors.delete(key);
    }
  },current,clear,response:trail.view};
}
export function reasoningRole(text:string){
  const s=text.normalize('NFKC').trim();
  if(/\?|是否|为什么|能否|如何|吗$/.test(s))return 'question';
  if(/撤回|更正|刚才说错|纠正一下|收回|\b(?:retract|correction)\b/i.test(s))return 'revision';
  if(/不同意|不建议|不赞成|我反对|不支持|\bdisagree\b/i.test(s))return 'counter';
  if(/例如|举个例子|因为|依据是|数据显示|实测|\b(?:because|for example)\b/i.test(s))return 'basis';
  if(/我认为|建议|我支持|我赞成|我们决定|\bi (?:think|suggest)\b/i.test(s))return 'position';
  return 'context';
}

// One bounded, local-only index per meeting. Never serialise it with the archive.
export function reasoningWindow(){
  const entries:{row:Row;role:ReturnType<typeof reasoningRole>}[]=[];
  function push(row:Row){
    entries.push({row,role:reasoningRole(row.text)});
    if(entries.length>200)entries.shift();
  }
  function select(term:string){
    const selected=new Set(entries.slice(-3).map(e=>e.row.id));
    const related=new Set<string>();
    const latest=new Map<string,string>();
    for(const {row,role} of entries){
      if(!coverage([row],term).count)continue;
      related.add(row.id);latest.set(role,row.id);
    }
    for(const role of ['revision','question','counter','position','basis','context']){
      const id=latest.get(role);if(id&&selected.size<8)selected.add(id);
    }
    for(const id of [...related].reverse())if(selected.size<8)selected.add(id);
    for(const e of entries.slice(-5).reverse())if(selected.size<8)selected.add(e.row.id);
    return {selected,related};
  }
  return {push,select};
}
export function candidates(rows:readonly Row[],confirmed:readonly {rowId:string}[]){
  const used=new Set(confirmed.map(x=>x.rowId));
  const result:{rowId:string;text:string;kind:'decision'|'task'}[]=[];
  for(const r of rows.slice(-200).reverse()){
    const text=r.text.trim();
    if(used.has(r.id)||text.length>300||/[?？“”「」"\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|是否|能否|要不|如果|假如|建议|可能|尚未|不再|取消|撤回|不负责|暂缓|改口|还没|没有|吗|但|不过|\b(?:if|not|never|maybe|but|cancelled)\b/i.test(text))continue;
    const decision=/^(?:我们|大家|本次会议|会议)?(?:一致|最终|正式|已经|已)?(?:决定|确定采用|通过了|同意采用)|^we (?:decided|agreed) to /i.test(text);
    if(!decision&&!/^(?:我来|我会|我负责|我们负责|我承诺|待办[：:]|下一步由|由.{1,16}负责)|^(?:i will|i'll|action item:) /i.test(text))continue;
    result.push({rowId:r.id,text,kind:decision?'decision':'task'});
    if(result.length===8)break;
  }
  return result;
}

export function nextCue(minutes:number|null,groups:readonly {alias:string;count:number}[],history:number){
  if(minutes!==null&&minutes<=2)return 'wrap';
  if(history)return 'follow';
  const known=groups.filter(g=>g.alias);
  if(known.length>=2&&Math.max(...known.map(g=>g.count))>=3*Math.min(...known.map(g=>g.count)))return 'invite';
  return 'focus';
}
export function participation(rows:readonly Row[],labels:ReadonlyMap<string,string>){
  const groups=new Map<string,{count:number;last:Row}>();
  for(const row of rows){
    const alias=labels.get(row.id)??'';
    const old=groups.get(alias);
    groups.set(alias,{count:(old?.count??0)+1,last:old&&old.last.atMs>row.atMs?old.last:row});
  }
  return Array.from(groups,([alias,group])=>({alias,...group}));
}
const concepts=[['读研','研究生','考研','读硕士','念硕士'],['就业','求职','找工作','招聘'],['项目经验','实践机会','工程实践','项目经历'],['人工智能','大模型','ai'],['芯片验证','硬件验证','芯片测试'],['本科生','大学生','本科阶段']];
const norm=(s:string)=>s.normalize('NFKC').toLowerCase();
const contains=(s:string,k:string)=>k==='ai'?/(?:^|[^a-z0-9])ai(?![a-z0-9])/.test(s):s.includes(k);
// One short trail per known subject. Only the newest question is visible in status.
function parallelResponses(term?:string){
  const tracks=new Map<string,ReturnType<typeof responseTrail>>();
  let latest='';
  function push(row:Row,now:number){
    const s=norm(row.text.trim());
    if(/更正|撤回|收回|纠正|说错|改口|作废|不算数|刚才.{0,10}有误|换个话题|下一题|下一个议题/.test(s)){
      tracks.clear();latest='';return;
    }
    for(const [key,t] of tracks){
      const v=t.view(now);
      if(!v||Number(row.id)-Number(v.ids[0])>8)tracks.delete(key);
    }
    const subjects=concepts.filter(g=>g.some(k=>contains(s,k)));
    const question=reasoningRole(s)==='question';
    if(subjects.length>1){if(question)latest='';return;}
    const key=term||subjects[0]?.[0]||(question?'':latest);
    if(question){
      latest='';
      if(!key||!coverage([row],key).count)return;
      latest=key;tracks.set(key,responseTrail(key));
    }
    const track=tracks.get(key);
    if(!track)return;
    track.push(row,now,tracks.size===1&&latest===key);
    return track.view(now);
  }
  function find(id:string,now:number){
    for(const t of tracks.values()){
      const v=t.view(now);if(v?.ids[0]===id)return v;
    }
  }
  return {push,find,view:(now:number)=>tracks.get(latest)?.view(now)};
}
// Full templates only: qualifiers, negations and comparisons must survive matching.
function questionKey(s:string){
  const q=s.replace(/^(?:我再问一下|再问一次|请问|那么|所以)[, ]?/,'').replace(/[?。!]+$/u,'').replace(/\s/gu,'');
  if(/^(?:(?:读研|读硕士|念硕士|读研究生)(?:到底)?(?:值得吗|值不值得|是否值得|划不划算|划算吗)|值不值得(?:读研|读硕士|念硕士|读研究生))$/.test(q))return 'grad:value';
  if(/^(?:读研|读硕士|读研究生)(?:如何|怎么)(?:选|选择)方向$/.test(q))return 'grad:direction';
  if(/^(?:找工作|求职)(?:如何|怎么)准备$/.test(q))return 'job:prepare';
  return q;
}
type Clue={kind:'premise'|'repeat'|'branch';refs:Row[]};
export function discussionClues(rows:readonly Row[],term:string,afterPause:number){
  const key=norm(term.trim());
  const clues:Clue[]=[];
  if(!key||!Number.isSafeInteger(afterPause)||afterPause<0)return clues;
  const terms=[key,...concepts.filter(g=>g.some(k=>contains(key,k))).flat()];
  const questions=new Map<string,Row>();
  const positions=new Map<number,{condition:string;row:Row;target:string}>();
  let pair:Row[]|undefined,repeat:Row[]|undefined,branch:Row|undefined;
  for(const row of rows.slice(-80)){
    if(!(Number(row.id)>afterPause))continue;
    const s=norm(row.text.trim());
    if(!terms.some(k=>contains(s,k))){
      if(/^(?:另外|顺便|题外话|另一个话题|建议另开一场|下次可以讨论)[, :、]?.{4}/u.test(s))branch=row;
      continue;
    }
    if(/[?]|如何|能否|为什么|怎么办|怎么做|吗$/.test(s)){
      const q=questionKey(s);
      if(q.length<4)continue;
      const prior=questions.get(q);
      if(prior)repeat=[prior,row];
      questions.set(q,row);continue;
    }
    const match=/^(?:如果|假如|对于|针对|当|在)([^,。;]{2,36})[, ]\s*(?:我|我们)?(不建议|反对|不支持|支持|建议|赞成)(.{2,})$/u.exec(s);
    if(!match)continue;
    const [,condition,verb,subject]=match;
    const stance=/^(?:不|反对)/.test(verb)?-1:1;
    const target=subject.replace(/[。!\s]+$/u,'');
    if(!terms.some(k=>contains(target,k))||/[;,。]|但是|不过/.test(target))continue;
    const other=positions.get(-stance);
    if(other&&other.condition!==condition&&other.target===target)pair=[other.row,row];
    positions.set(stance,{condition,row,target});
  }
  if(pair)clues.push({kind:'premise',refs:pair});
  if(repeat)clues.push({kind:'repeat',refs:repeat});
  if(branch)clues.push({kind:'branch',refs:[branch]});
  return clues;
}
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
