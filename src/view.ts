import type { replay } from './meeting.ts';

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (ms: number) => `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}`;

export function html(view: ReturnType<typeof replay>['shared']): string {
  const title = escape(view.title);
  const status = view.status === 'paused' ? '已暂停' : view.status === 'stopped' ? '已结束' : '记录中';
  const topics = view.agenda.map((name: string, i: number) => ({
    n: i + 1, name: escape(name), rows: view.rows.filter(s => s.topic === i + 1),
  }));
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${title} · Friday</title><style>
body{margin:0;background:#f7f5ed;color:#123e3c;font:16px/1.75 system-ui,sans-serif;overflow-wrap:anywhere}
header{background:#103f40;color:#fffdf5;padding:36px max(6%,(100% - 1060px)/2)}
header b{font:bold 26px Georgia;color:#a9e7cf}header small{float:right;color:#cdf2e4}
h1{font-size:clamp(26px,4vw,42px);margin:24px 0 6px;line-height:1.35}
main{display:grid;grid-template-columns:24% 1fr;gap:5%;width:min(88%,1060px);margin:36px auto}
nav{position:sticky;top:20px;align-self:start;max-height:88vh;overflow:auto}
a{display:block;color:inherit;text-decoration:none;padding:10px;border-radius:8px}
a:hover,a:focus-visible{background:#dbece4}span{color:#217569;font:600 14px monospace;margin-right:12px}
section{background:#fffef9;border:1px solid #dce3dc;border-radius:16px;padding:0 5%;margin-bottom:24px;scroll-margin:20px}
section:target{border-color:#217569}h2{font-size:20px}article{border-top:1px solid #e8e9e0;padding:18px 0}
small,nav strong{color:#536b67;font-size:14px}p{margin:6px 0 0;white-space:pre-wrap}
aside{background:#f7e8cd;color:#774816;border-radius:10px;padding:10px 18px;margin-bottom:14px}
@media(max-width:680px){main{display:block;margin:20px auto}nav{position:static;margin-bottom:18px}a{display:inline-block}}
</style></head><body><header id="top"><small>模拟回放 · ${status}</small><b>Friday</b>　会议摘录
<h1>${title}</h1>当前议题 ${view.currentTopic}/${topics.length}　·　${view.rows.length} 条发言
<p>以下为分议题发言摘录，未经审核，不代表会议共识。</p></header>
<main><nav aria-label="议程"><strong>议程</strong>
${topics.map(t => `<a href="#topic-${t.n}"><span>${pad(t.n)}</span>${t.name}</a>`).join('')}
</nav><div>
${view.gaps.map(g => `<aside>记录暂停：${stamp(g.start)} – ${g.end === undefined ? '未恢复' : stamp(g.end)}</aside>`).join('')}
${topics.map(t => `<section id="topic-${t.n}"><h2><span>${pad(t.n)}</span>${t.name}</h2>
${t.rows.map(s => `<article><span>${stamp(s.atMs)}</span><strong>${escape(s.speaker)}</strong>
<small> · ${escape(s.segment)} v${s.revision}</small><p>${escape(s.text)}</p></article>`).join('') || '<article>暂无记录</article>'}
</section>`).join('')}
<a href="#top">↑ 返回顶部</a></div></main></body></html>`;
}
