// Generated from src/local-host.ts by npm run build:plugin. Do not edit.

// src/local-center.ts
import { randomUUID } from "node:crypto";

// src/terms.ts
var acronyms = ["rtl", "fpga", "eda", "llm", "ai", "asic", "soc", "cpu", "gpu", "npu", "tpu", "vhdl", "uvm", "sram", "dram", "hbm", "pcie", "ddr"];
var forms = [
  "risc[ \\t]*(?:[-‐–][ \\t]*)?v",
  "system[ \\t]*verilog",
  "verilog",
  ...acronyms.flatMap((key) => [key, [...key].join("[ \\t]+")])
];
var part = "[\\p{Script=Latin}\\p{N}\\p{M}_]";
var pattern = new RegExp(`(?<!${part})(?:${forms.join("|")})(?!${part})`, "gu");
function termKeys(text) {
  const keys = /* @__PURE__ */ new Set();
  for (const [term] of text.normalize("NFKC").toLowerCase().matchAll(pattern)) {
    keys.add(term.replace(/[^a-z]/g, ""));
    if (keys.size === 16) break;
  }
  return [...keys];
}

// src/links.ts
var ref = ({ segment, revision, atMs }) => ({ segment, revision, atMs });
var explicit = /[?？]|[吗呢][。！!，,]*$|请问|^(?:who|what|when|where|why|which|how|(?:can|could|should|would|do|will)\s+(?:you|we|they|i))\b/iu;
var question = /是否|能否|有没有|要不要|是不是|能不能|可不可以|行不行|对不对|谁|哪|如何|怎么|何时|什么|多少|几时|多久/u;
function isQuestion(text) {
  if (explicit.test(text)) return true;
  if (!question.test(text)) return false;
  const rest = text.replace(/(?:^|[，,。；;]|(?:我|我们|可以|建议|需要|已经|会|并|再|同时|负责))\s*(?:解释|说明|演示|展示|介绍)(?:一下|了)?\s*(?:为什么|如何|怎么|何时|是否)/gu, " ").replace(/我们?(?:已经|早就|都)?(?:知道|清楚|明白)(?:该|应该)?(?:怎么|如何|何时|谁|什么时候|为什么|是否)/gu, " ").replace(/(?:什么时候|何时|几时)(?=[^，,。！!；;\n]{0,16}[，,]?\s*(?:目前|暂时)?(?:还没有?|尚未|未)(?:确定|定|敲定|明确))/gu, " ").replace(/(?:谁|哪[个天里]|怎么|(?<!为)什么(?:时候)?)都(?:可以|行|一样)/gu, " ");
  return question.test(rest);
}
var words = new Intl.Segmenter("zh", { granularity: "word" });
var common = new Set(`
  我 你 他 她 它 谁 这 那 在 是 有 来 要 能 会 可 的 了 就 还 再 先 都 不 没 给 由 把 做 看 说 吗 呢
  我们 你们 他们 大家 我来 这个 那个 这些 那些 这样 一下 看一下 刚才 刚刚 最近 之前 现在 今天 明天 下周 已经 还有 没有
  请问 什么 什么时候 时候 哪些 哪个 怎么 怎么样 如何 为什么 多少 是否 能否 有没有 要不要 是不是 能不能 可以 需要 应该 可能
  会议 讨论 提到 关于 问题 情况 内容 事情 项目 方案 时间 条件 负责 负责人 跟进 确认 确定 处理 完成 推进 进行 帮忙 开始 安排
  the an this that these those it we you they our your their there here for to of from in on at by with about and or but if so not
  who what when where why how which is are was were be been have has had can could would should will do does did need please
  today tomorrow now next week meeting question issue project plan time discuss confirm check
`.trim().split(/\s+/u));
function keywords(text) {
  const terms = new Set(termKeys(text));
  let previous = "";
  for (const { segment, isWordLike } of words.segment(text.toLowerCase())) {
    if (!isWordLike || common.has(segment) || new RegExp("^\\p{N}+$", "u").test(segment)) {
      previous = "";
      continue;
    }
    if (new RegExp("^\\p{Script=Han}$", "u").test(segment)) {
      if (previous) terms.add(previous + segment);
      previous = previous ? "" : segment;
    } else {
      if (segment.length > 1 && segment.length <= 64) terms.add(segment);
      previous = "";
    }
  }
  return terms;
}
function links({ rows, gaps }) {
  const questions = /* @__PURE__ */ new Set();
  let start = rows.length;
  while (start && questions.size < 8) {
    if (isQuestion(rows[--start].text.trim())) questions.add(start);
  }
  if (!questions.size) return [];
  const result = [];
  const pending = /* @__PURE__ */ new Map();
  let gap = 0;
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    if (row.topic !== rows[i - 1]?.topic) pending.clear();
    while (gap < gaps.length && gaps[gap].start <= row.atMs) {
      if (gaps[gap].end !== gaps[gap].start) pending.clear();
      gap++;
    }
    if (questions.has(i)) {
      const link = { question: ref(row), terms: [] };
      result.push(link);
      const terms = keywords(row.text);
      if (terms.size) pending.set(link, terms);
    } else if (pending.size) {
      const terms = [...keywords(row.text)];
      for (const [link, wanted] of pending) {
        if (row.atMs <= link.question.atMs) continue;
        const shared = terms.filter((term) => wanted.has(term));
        if (!shared.length) continue;
        link.response = ref(row);
        link.terms = shared.slice(0, 4);
        pending.delete(link);
      }
    }
    if (!pending.size && result.length === questions.size) break;
  }
  return result;
}

// src/panel-evidence.ts
var words2 = new Intl.Segmenter("zh", { granularity: "word" });
function invalid() {
  throw new Error("无效的摘录查询参数。");
}
function integer(value, max) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) invalid();
  return value;
}
function search(query) {
  if (typeof query !== "string" || query.length > 100 || !query.trim()) invalid();
  const phrase = query.trim().normalize("NFKC").toLowerCase();
  const keys = termKeys(phrase);
  const terms = /* @__PURE__ */ new Set();
  for (const { segment, isWordLike } of words2.segment(phrase)) {
    if (isWordLike && segment.length > 1 && !keys.some((key) => key.includes(segment))) terms.add(segment);
  }
  return (row) => {
    const text = row.text.normalize("NFKC").toLowerCase();
    const found = keys.length ? termKeys(text) : [];
    const matches = keys.filter((key) => found.includes(key)).length;
    if (keys.length && !matches) return 0;
    let score = matches * 3 + (text.includes(phrase) ? 1 : 0);
    for (const term of terms) if (text.includes(term)) score++;
    return score;
  };
}
function clock(ms) {
  const s = Math.floor(ms / 1e3);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
function evidence(rows, marks, epochs, args) {
  if (!args || typeof args !== "object" || Array.isArray(args) || !Object.hasOwn(args, "action")) invalid();
  const { action } = args;
  if (Reflect.ownKeys(args).some((k) => k !== "action" && k !== "limit" && !(action === "line" && k === "lineId") && !(action === "recent" && k === "minutes") && !(action === "search" && k === "query"))) invalid();
  const limit = Object.hasOwn(args, "limit") ? integer(args.limit, 12) : 8;
  const replies = /* @__PURE__ */ new Map();
  let candidates = rows;
  let score;
  let truncated = false;
  switch (action) {
    case "line": {
      const id = args.lineId;
      if (typeof id !== "string" || !/^[1-9][0-9]{0,8}$/.test(id)) invalid();
      candidates = rows.slice(Number(id) - 1, Number(id));
      score = (r) => Number(r.id === id);
      break;
    }
    case "recent": {
      const minutes2 = Object.hasOwn(args, "minutes") ? integer(args.minutes, 60) : 5;
      const since = rows.reduce((ms, r) => Math.max(ms, r.atMs), 0) - minutes2 * 6e4;
      score = (r) => Number(r.atMs >= since);
      break;
    }
    case "marked":
      score = (r) => Number(marks.has(r.id));
      break;
    case "search":
      score = search(Object.hasOwn(args, "query") ? args.query : void 0);
      break;
    case "questions": {
      const from = Math.max(0, rows.length - 200);
      let epoch = 0;
      const window = rows.slice(from).map((r, i) => {
        while (epoch < epochs.length && epochs[epoch] <= from + i) epoch++;
        return { ...r, segment: r.id, revision: 1, topic: String(epoch) };
      }).sort((a, b) => a.atMs - b.atMs);
      const questions = links({ rows: window, gaps: [] });
      const ids = new Set(questions.map((q) => q.question.segment));
      for (const q of questions) if (q.response) replies.set(q.question.segment, q.response.segment);
      candidates = window;
      score = (r) => Number(ids.has(r.id));
      truncated = from > 0;
      if (!truncated && questions.length === 8) {
        const first = window.findIndex((r) => ids.has(r.id));
        truncated = links({ rows: window.slice(0, first), gaps: [] }).length > 0;
      }
      break;
    }
    default:
      invalid();
  }
  const ranked = candidates.map((row) => ({ row, score: score(row) })).filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score || b.row.atMs - a.row.atMs);
  const items = [];
  let remaining = 3e3;
  for (const { row } of ranked) {
    if (items.length === limit || !remaining) {
      truncated = true;
      break;
    }
    const text = row.text.slice(0, Math.min(500, remaining)).replace(/[\uD800-\uDBFF]$/, "");
    if (text.length < row.text.length) truncated = true;
    if (!text) break;
    remaining -= text.length;
    const item = { id: row.id, time: clock(row.atMs), speaker: row.speaker, text };
    const response = replies.get(row.id);
    if (response) item.responseId = response;
    items.push(item);
  }
  return { items, truncated };
}

// src/facilitate.ts
function responseTrail(term) {
  let q, topic = "", seen = 0, phase = "asked", ids = [];
  let inferred = false;
  function reset() {
    q = void 0;
    ids = [];
    inferred = false;
  }
  function view(now) {
    if (q && now - seen >= 12e4) reset();
    return q ? { phase, ids: [...ids], expires: seen + 12e4, ...inferred ? { inferred: true } : {} } : void 0;
  }
  function push(row, now, unambiguous) {
    view(now);
    const s = row.text.trim();
    if (/更正|撤回|收回|纠正|说错|改口|作废|刚才.{0,10}有误|换个话题|下一题|下一个议题/.test(s)) return reset();
    if (q && (row.atMs - q.atMs >= 12e4 || Number(row.id) - Number(q.id) > 8)) reset();
    if (s.length > 300 || q && row.atMs < q.atMs) return;
    const role = reasoningRole(s);
    if (role === "question") {
      reset();
      const key = term || concepts.find((g) => g.some((k) => contains(norm(s), k)))?.[0];
      if (!key || !coverage([row], key).count) return;
      q = row;
      topic = key;
      seen = now;
      phase = "asked";
      ids = [row.id];
      return;
    }
    if (!q) return;
    if (unambiguous && phase === "asked" && Number(row.id) === Number(q.id) + 1 && now - seen <= 15e3 && row.atMs - q.atMs <= 15e3 && questionKey(norm(q.text.trim())) === "grad:value" && /^(?:我建议|我的建议是)(?:先)?(?:算算|算一下|考虑一下|评估一下)(?:时间|机会)成本[。！!]*$/.test(s)) {
      inferred = true;
      phase = "reply";
      ids.push(row.id);
      return;
    }
    if (/^(?:谢谢[，, ]*)?(?:这个问题已经解决了|这个问题解决了|这回答了我的问题|我的问题已经得到解答)[。！!]*$/.test(s)) {
      if ((phase === "reply" || phase === "supported") && Number(row.id) === Number(ids.at(-1)) + 1) {
        phase = "acknowledged";
        ids.push(row.id);
      }
      return;
    }
    if (!coverage([row], topic).count || /不是不同意|并非不同意|没有分歧|没有异议|不反对|假如|据说|“|「/.test(s)) return;
    if (/不同意|我反对|我有异议|存在分歧|\bdisagree\b/i.test(s)) {
      if (phase !== "disputed") {
        phase = "disputed";
        ids.push(row.id);
      }
    } else if ((phase === "asked" || phase === "reply") && role === "basis") {
      phase = "supported";
      ids.push(row.id);
    } else if (phase === "asked" && role === "position") {
      phase = "reply";
      ids.push(row.id);
    }
  }
  return { push, view };
}
function intervention(plan, startedAt) {
  const focus = plan?.topics.find((t) => !t.done && t.title.trim());
  const term = focus?.keyword?.trim() || focus?.title.trim();
  const minutes2 = plan?.topics.reduce((sum, t) => sum + t.budget, 0) ?? 0;
  const cutoff = minutes2 > 0 ? (minutes2 - 2) * 6e4 : Infinity;
  const goal = plan?.goal ?? "";
  const angles = [["criteria", /评价机制|评价偏差|筛选标准|招聘公平/], ["partnership", /校企合作|产教融合/], ["practice", /学习方向|培养能力|学生成长/]].filter(([, pattern2]) => pattern2.test(goal));
  let elapsed = 0;
  let recent = [], cue, last = -Infinity;
  const anchors = /* @__PURE__ */ new Map();
  function clear() {
    recent = [];
    cue = void 0;
    anchors.clear();
  }
  function current(now) {
    if (cue && now >= cue.expires) clear();
    return cue;
  }
  function push(row, now) {
    current(now);
    elapsed = Math.max(elapsed, row.atMs);
    const remaining = cutoff - Math.max(elapsed, startedAt === void 0 ? 0 : now - startedAt);
    if (plan?.topics.length && !term || remaining <= 0) return clear();
    const raw = row.text.trim();
    if (/更正|撤回|说错|收回|纠正|改口|作废|不算数|刚才.{0,10}有误|已经回答|解释一下|换个话题|下一题|下一个议题|分别是|两个阶段|不同阶段|我明白了|这个问题(?:已经)?解决了|这回答了我的问题|我的问题已经得到解答|并不矛盾|区别在于|我补充|因为/.test(raw)) return clear();
    const s = raw.replace(/^(?:回到刚才的问题|回到刚才|回到前面的问题|接着刚才的话题|再回到这个问题)[，,：: ]+/u, "");
    const returning = s !== raw;
    if (cue) {
      if (!/^(嗯+|好|好的|继续|谢谢)[。！!]*$/.test(s)) clear();
      return;
    }
    if (now - last < 6e4 || s.length > 300 || elapsed - row.atMs > 12e4) return;
    if (/(?:初筛|筛简历|招聘|录用|面试).{0,12}(?:不看|不再|不会|并非|不考虑|不重视|不主要看|没有要求)/.test(s)) return clear();
    for (const [key2, a] of anchors) if (Math.max(now - a.seen, elapsed - a.row.atMs) > 6e5) anchors.delete(key2);
    const candidate = returning ? { ...row, text: s } : row;
    recent = recent.filter((r) => row.atMs >= r.atMs && row.atMs - r.atMs <= 12e4).slice(-7);
    function offer(kind, prior) {
      if (term && !coverage([prior, row], term).count && !(kind === "stages" && /招聘|初筛|录用|求职/.test(term))) return;
      if (kind === "stages" && angles.length === 1) kind = angles[0][0];
      let ids = [prior.id, row.id], inferred = false;
      if (kind === "repeat") {
        const prev = trail.find(prior.id, now);
        if (prev?.ids[0] === prior.id) {
          if (prev.phase === "supported" || prev.phase === "acknowledged") return clear();
          if (prev.phase === "reply" || prev.phase === "disputed") {
            if (row.atMs - prior.atMs >= 12e4 || Number(row.id) - Number(prior.id) > 8) return clear();
            kind = prev.phase === "reply" ? "basis" : "contrast";
            ids = [...prev.ids, row.id];
            inferred = !!prev.inferred;
          }
        }
      }
      cue = { kind, ids, expires: now + Math.min(45e3, remaining), ...inferred ? { inferred: true } : {} };
      last = now;
      recent = [];
      anchors.clear();
    }
    const hiring = /(招聘|招人|录用|面试).{0,16}(看重|主要看|更看|优先看|重视).{0,8}(项目|作品)/;
    const screening = /(初筛|筛简历|简历筛选).{0,12}(看重|优先|先看|主要看|考虑).{0,8}(院校|学校|学历)/;
    const assertive = (t) => !/[?？“”「」『』"‘’]|听说|据说|据传|传闻|转述|引用|有人说|是否|并非|不|没|假如|吗|比如|不是|分别/.test(t);
    const pool = [...recent].reverse();
    if (returning) for (const { row: r } of [...anchors.values()].reverse()) {
      if (r.atMs <= row.atMs && !pool.includes(r)) pool.push(r);
    }
    for (const prior of pool) {
      if (assertive(s) && assertive(prior.text) && (hiring.test(prior.text) && screening.test(s) || screening.test(prior.text) && hiring.test(s))) return offer("stages", prior);
      const term2 = concepts.find((g) => g.some((k) => contains(norm(s), k)) && g.some((k) => contains(norm(prior.text), k)))?.[0];
      if (!term2) continue;
      const hit = discussionClues([prior, candidate], term2, 0).find((c) => c.kind !== "branch");
      if (hit && hit.kind !== "branch") return offer(hit.kind, prior);
    }
    recent.push(candidate);
    const topic = concepts.findIndex((g) => g.some((k) => contains(norm(s), k)));
    const key = assertive(s) && hiring.test(s) ? "hire" : assertive(s) && screening.test(s) ? "screen" : topic < 0 ? "" : reasoningRole(s) === "question" ? `q${topic}` : /^(如果|假如|对于|针对|当|在).{2,36}[，, ]/.test(s) ? `p${topic}` : "";
    if (key) {
      anchors.delete(key);
      anchors.set(key, { row: candidate, seen: now });
    }
  }
  const trail = parallelResponses(term);
  return { push(row, now) {
    push(row, now);
    const after = !plan?.topics.length || term ? trail.push(row, now) : void 0;
    if (after && after.phase !== "asked") {
      if (after.phase === "supported" || after.phase === "acknowledged") recent = recent.filter((r) => r.id !== after.ids[0]);
      for (const [key, a] of anchors) if (a.row.id === after.ids[0]) anchors.delete(key);
    }
  }, current, clear, response: trail.view };
}
function reasoningRole(text) {
  const s = text.normalize("NFKC").trim();
  if (/\?|是否|为什么|能否|如何|吗$/.test(s)) return "question";
  if (/撤回|更正|刚才说错|纠正一下|收回|\b(?:retract|correction)\b/i.test(s)) return "revision";
  if (/不同意|不建议|不赞成|我反对|不支持|\bdisagree\b/i.test(s)) return "counter";
  if (/例如|举个例子|因为|依据是|数据显示|实测|\b(?:because|for example)\b/i.test(s)) return "basis";
  if (/我认为|建议|我支持|我赞成|我们决定|\bi (?:think|suggest)\b/i.test(s)) return "position";
  return "context";
}
function reasoningWindow() {
  const entries = [];
  function push(row) {
    entries.push({ row, role: reasoningRole(row.text) });
    if (entries.length > 200) entries.shift();
  }
  function select(term) {
    const selected = new Set(entries.slice(-3).map((e) => e.row.id));
    const related = /* @__PURE__ */ new Set();
    const latest = /* @__PURE__ */ new Map();
    for (const { row, role } of entries) {
      if (!coverage([row], term).count) continue;
      related.add(row.id);
      latest.set(role, row.id);
    }
    for (const role of ["revision", "question", "counter", "position", "basis", "context"]) {
      const id = latest.get(role);
      if (id && selected.size < 8) selected.add(id);
    }
    for (const id of [...related].reverse()) if (selected.size < 8) selected.add(id);
    for (const e of entries.slice(-5).reverse()) if (selected.size < 8) selected.add(e.row.id);
    return { selected, related };
  }
  return { push, select };
}
var concepts = [["读研", "研究生", "考研", "读硕士", "念硕士"], ["就业", "求职", "找工作", "招聘"], ["项目经验", "实践机会", "工程实践", "项目经历"], ["人工智能", "大模型", "ai"], ["芯片验证", "硬件验证", "芯片测试"], ["本科生", "大学生", "本科阶段"]];
var norm = (s) => s.normalize("NFKC").toLowerCase();
var contains = (s, k) => k === "ai" ? /(?:^|[^a-z0-9])ai(?![a-z0-9])/.test(s) : s.includes(k);
function parallelResponses(term) {
  const tracks = /* @__PURE__ */ new Map();
  let latest = "";
  function push(row, now) {
    const s = norm(row.text.trim());
    if (/更正|撤回|收回|纠正|说错|改口|作废|不算数|刚才.{0,10}有误|换个话题|下一题|下一个议题/.test(s)) {
      tracks.clear();
      latest = "";
      return;
    }
    for (const [key2, t] of tracks) {
      const v = t.view(now);
      if (!v || Number(row.id) - Number(v.ids[0]) > 8) tracks.delete(key2);
    }
    const subjects = concepts.filter((g) => g.some((k) => contains(s, k)));
    const question2 = reasoningRole(s) === "question";
    if (subjects.length > 1) {
      if (question2) latest = "";
      return;
    }
    const key = term || subjects[0]?.[0] || (question2 ? "" : latest);
    if (question2) {
      latest = "";
      if (!key || !coverage([row], key).count) return;
      latest = key;
      tracks.set(key, responseTrail(key));
    }
    const track = tracks.get(key);
    if (!track) return;
    track.push(row, now, tracks.size === 1 && latest === key);
    return track.view(now);
  }
  function find(id, now) {
    for (const t of tracks.values()) {
      const v = t.view(now);
      if (v?.ids[0] === id) return v;
    }
  }
  return { push, find, view: (now) => tracks.get(latest)?.view(now) };
}
function questionKey(s) {
  const q = s.replace(/^(?:我再问一下|再问一次|请问|那么|所以)[, ]?/, "").replace(/[?。!]+$/u, "").replace(/\s/gu, "");
  if (/^(?:(?:读研|读硕士|念硕士|读研究生)(?:到底)?(?:值得吗|值不值得|是否值得|划不划算|划算吗)|值不值得(?:读研|读硕士|念硕士|读研究生))$/.test(q)) return "grad:value";
  if (/^(?:读研|读硕士|读研究生)(?:如何|怎么)(?:选|选择)方向$/.test(q)) return "grad:direction";
  if (/^(?:找工作|求职)(?:如何|怎么)准备$/.test(q)) return "job:prepare";
  return q;
}
function discussionClues(rows, term, afterPause) {
  const key = norm(term.trim());
  const clues = [];
  if (!key || !Number.isSafeInteger(afterPause) || afterPause < 0) return clues;
  const terms = [key, ...concepts.filter((g) => g.some((k) => contains(key, k))).flat()];
  const questions = /* @__PURE__ */ new Map();
  const positions = /* @__PURE__ */ new Map();
  let pair, repeat, branch;
  for (const row of rows.slice(-80)) {
    if (!(Number(row.id) > afterPause)) continue;
    const s = norm(row.text.trim());
    if (!terms.some((k) => contains(s, k))) {
      if (/^(?:另外|顺便|题外话|另一个话题|建议另开一场|下次可以讨论)[, :、]?.{4}/u.test(s)) branch = row;
      continue;
    }
    if (/[?]|如何|能否|为什么|怎么办|怎么做|吗$/.test(s)) {
      const q = questionKey(s);
      if (q.length < 4) continue;
      const prior = questions.get(q);
      if (prior) repeat = [prior, row];
      questions.set(q, row);
      continue;
    }
    const match = /^(?:如果|假如|对于|针对|当|在)([^,。;]{2,36})[, ]\s*(?:我|我们)?(不建议|反对|不支持|支持|建议|赞成)(.{2,})$/u.exec(s);
    if (!match) continue;
    const [, condition, verb, subject] = match;
    const stance = /^(?:不|反对)/.test(verb) ? -1 : 1;
    const target = subject.replace(/[。!\s]+$/u, "");
    if (!terms.some((k) => contains(target, k)) || /[;,。]|但是|不过/.test(target)) continue;
    const other = positions.get(-stance);
    if (other && other.condition !== condition && other.target === target) pair = [other.row, row];
    positions.set(stance, { condition, row, target });
  }
  if (pair) clues.push({ kind: "premise", refs: pair });
  if (repeat) clues.push({ kind: "repeat", refs: repeat });
  if (branch) clues.push({ kind: "branch", refs: [branch] });
  return clues;
}
function coverage(rows, term) {
  const key = norm(term.trim());
  const groups = concepts.filter((group) => group.some((k) => contains(key, k)));
  const hits = [];
  let count = 0, dispute, decision, question2;
  if (key) for (const row of rows) {
    const s = norm(row.text);
    if (!contains(s, key) && !groups.some((group) => group.some((k) => contains(s, k)))) continue;
    if (/(?:没有|还没|尚未|暂不|不再|未曾).{0,5}(?:讨论|谈及|提到|涉及)/u.test(s)) continue;
    count++;
    if (hits.length < 3) hits.push(row);
    if (/[?？]|如何|能否|为什么|怎么办/u.test(s)) question2 = row;
    else if (/不同意|我反对|有分歧|不赞成/u.test(s) && !/没有分歧|并非不同意|不是不同意/.test(s)) dispute = row;
    else if (/^(我们|大家|会议)?(一致|最终|已)?(决定|确定|通过了)/u.test(s.trim())) decision = row;
  }
  const focus = dispute ?? question2 ?? decision;
  if (focus && !hits.includes(focus)) hits[2] = focus;
  const stage = dispute ? "dispute" : decision ? "decision" : count >= 4 ? "repeated" : count >= 2 ? "initial" : count ? "mention" : "none";
  return { hits, count, stage, cue: dispute ? "compare" : question2 ? "ask" : decision ? "verify" : count ? "example" : "invite", focus };
}

// src/panel-minutes.ts
function statement(s) {
  if (/[?？]|[吗呢吧][。！!]*$|请问|是否|能否|有没有|要不要|是不是|能不能|谁|哪|如何|怎么|何时|什么|如果|假如|除非|可能|也许|建议|提议|考虑|暂定|待定|打算|希望|取消|撤回|作废/u.test(s)) return;
  if (/不同意|不赞成|不认同|反对|有异议|有分歧|存在分歧|意见不一|没谈拢|保留意见|有不同看法/u.test(s) && !/(?:不|没|无|未|并非|没有|无人|消除|解决).{0,6}(?:不同意|不赞成|不认同|反对|异议|分歧|不同看法|保留意见)|意见一致|(?:分歧|异议).{0,6}(?:消除|解决|不存在)/u.test(s)) return "dispute";
  if (/没|未(?!来)|并非|无需|无须|别让|尚待|再说|算了/u.test(s)) return;
  if (/^(?:(?:我们|大家|会议|团队|本次会议)?(?:已经|已|最终|正式|一致)*决定(?!权|性|因素|书|于)|决议[：:]|就这么定|那就定|就按.+执行|一致通过|最终确定)/u.test(s) && !/不再算|不算|不是|不确定|不做决定/u.test(s)) return "decision";
  if (/不|无待办|已经|已完成|已提交|已交付|已处理|已关闭|结束了/u.test(s)) return;
  if (/待办[：:](?!无|暂无)|由.{1,32}负责(?!人)|我(?:来(?!自|到|了|说|看|讲)|负责|承诺)|请.{0,40}(?:确认|跟进|提交|完成|整理|核对|补充|更新)|我(?:会|将|今天|明天|下周|会后).{0,16}(?:确认|跟进|提交|完成|整理|交付|发送|补充|更新|发给|联系)/u.test(s)) return "task";
}
function minutes(rows, epochs) {
  let epoch = 0;
  const ordered = rows.map((r, i) => {
    while (epoch < epochs.length && epochs[epoch] <= i) epoch++;
    return { ...r, segment: r.id, revision: 1, topic: String(epoch) };
  }).sort((a, b) => a.atMs - b.atMs);
  const questions = new Set(links({ rows: ordered, gaps: [] }).map((q) => q.question.segment));
  const counts = { decision: 0, task: 0, dispute: 0, question: 0 };
  const items = [];
  for (let i = ordered.length - 1; i >= 0 && items.length < 32; i--) {
    const { id, text } = ordered[i];
    const kind = questions.has(id) ? "question" : statement(text.replace(/\s+/gu, ""));
    if (!kind || counts[kind] >= 8) continue;
    counts[kind]++;
    items.push({ kind, id, text: text.slice(0, 240).replace(/[\uD800-\uDBFF]$/u, "") });
  }
  return items;
}

// src/local-center.ts
function validatePlan(value) {
  const { goal, topics, version } = value ?? {};
  const valid = (s, n) => typeof s === "string" && s.length <= n && !/[\x00-\x1f\x7f]/.test(s);
  if (!valid(goal, 300) || !Array.isArray(topics) || topics.length > 40 || !Number.isSafeInteger(version) || version < 1) reject();
  return { goal, version, topics: topics.map((item) => {
    if (!item || !valid(item.title, 240) || !Number.isInteger(item.budget) || item.budget < 0 || item.budget > 1440 || item.keyword !== void 0 && !valid(item.keyword, 80) || item.done !== void 0 && typeof item.done !== "boolean") reject();
    const { title, keyword, done, budget } = item;
    return { title, keyword, done, budget };
  }) };
}
function checkedItem(raw, rows) {
  const { key, rowId, kind, text, owner, due, done } = raw ?? {};
  const line = (s, n) => typeof s === "string" && s.length <= n && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
  if (typeof key !== "string" || !/^[a-f0-9-]{36}$/.test(key) || typeof rowId !== "string" || rows[Number(rowId) - 1]?.id !== rowId || !line(text, 300) || !text.trim() || !line(owner, 60) || typeof done !== "boolean" || typeof due !== "string" || kind !== "decision" && kind !== "task" || kind === "decision" && (due || owner || done)) reject();
  if (due && (!/^[1-9]\d{3}-\d\d-\d\d$/.test(due) || !Number.isFinite(Date.parse(due)) || new Date(due).toISOString().slice(0, 10) !== due)) reject();
  return { key, rowId, kind, text: text.trim(), owner: owner.trim(), due, done };
}
function checkedList(raw, rows) {
  if (raw === void 0) return [];
  if (!Array.isArray(raw) || raw.length > 100) reject();
  const items = raw.map((item) => checkedItem(item, rows));
  if (new Set(items.map((item) => item.key)).size !== items.length) reject();
  return items;
}
var PanelError = class extends Error {
};
function reject(message = "请求无效，请刷新后重试。") {
  throw new PanelError(message);
}
var overlap = (a, b) => a.pid === b.pid || a.ancestors.includes(b.pid) || b.ancestors.includes(a.pid);
function snapshot(m) {
  const { id, title, sessionId, mic, rehearsal, startedAt, endedAt, state, rows, epochs, reads, chars } = m;
  return { version: 1, id, title, sessionId, mic, rehearsal, startedAt, endedAt, state, rows, epochs, reads, chars, marks: [...m.marks], plan: m.plan, actions: m.actions };
}
function restore(raw) {
  const { version, id, title, sessionId, mic, rehearsal, startedAt, endedAt, state, rows, epochs, reads, chars, marks } = raw;
  const savedPlan = raw.plan;
  const safe = (n) => Number.isSafeInteger(n) && n >= 0;
  if (version !== 1 || typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) || typeof title !== "string" || !title.trim() || title.length > 60 || sessionId !== void 0 && (typeof sessionId !== "string" || !sessionId || sessionId.length > 256 || /[\s\x00-\x1f\x7f]/.test(sessionId)) || typeof mic !== "boolean" || typeof rehearsal !== "boolean" || !safe(startedAt) || endedAt !== void 0 && !safe(endedAt) || !safe(reads) || reads > 30 || !safe(chars) || chars > 3e3 * reads || !Array.isArray(rows) || rows.length > 1e5 || !Array.isArray(epochs) || epochs.length > rows.length + 1 || epochs.some((n, i) => !safe(n) || n > rows.length || i > 0 && n <= epochs[i - 1]) || !Array.isArray(marks) || marks.length > rows.length) throw Error();
  let size = 0;
  const clean = rows.map(({ id: id2, text, speaker, atMs }, i) => {
    if (String(i + 1) !== id2 || !safe(atMs) || typeof text !== "string" || !text.trim() || text.length > 16384 || (size += text.length) > 8e6 || !(speaker === "应用音频" || mic && speaker === "本机麦克风")) throw Error();
    return { id: id2, text, speaker, atMs };
  });
  if (marks.some((key) => typeof key !== "string" || clean[Number(key) - 1]?.id !== key)) throw Error();
  const ended = state === "ended" && endedAt !== void 0;
  const actions = checkedList(raw.actions, clean);
  return {
    id,
    title,
    sessionId,
    mic,
    rehearsal,
    startedAt,
    endedAt: endedAt ?? startedAt + (clean.at(-1)?.atMs ?? 0),
    state: ended ? "ended" : "interrupted",
    actions,
    actionVersion: randomUUID(),
    notice: ended ? void 0 : "从本地快照恢复；记录可能不完整，未恢复采集。",
    source: "本机归档",
    rows: clean,
    epochs,
    marks: new Set(marks),
    plan: savedPlan === void 0 ? void 0 : validatePlan(savedPlan),
    reads,
    chars,
    granted: false,
    citations: [],
    saved: true,
    saveError: false,
    restored: true,
    levels: { remote: 0, mic: 0 }
  };
}
function companion(deps) {
  const entries = /* @__PURE__ */ new Map();
  const choices = /* @__PURE__ */ new Map();
  let rec, recWorker, recTarget;
  let closed = false;
  let store = deps.store;
  let archiveError = false;
  try {
    const history = (store?.load() ?? []).map(restore).sort((a, b) => a.startedAt - b.startedAt);
    for (const m of history) {
      if (entries.has(m.id) || m.sessionId && history.some((n) => n !== m && n.sessionId === m.sessionId)) throw Error();
      entries.set(m.id, m);
    }
  } catch {
    entries.clear();
    store = void 0;
    archiveError = true;
  }
  const pending = /* @__PURE__ */ new Map();
  const windows = /* @__PURE__ */ new WeakMap();
  const prompts = /* @__PURE__ */ new WeakMap();
  const outdated = /* @__PURE__ */ new WeakSet();
  function reasoning(m) {
    let index = windows.get(m);
    if (!index) {
      index = reasoningWindow();
      for (const row of m.rows.slice(Math.max(m.epochs.at(-1) ?? 0, m.rows.length - 200))) index.push(row);
      windows.set(m, index);
    }
    return index;
  }
  function cancel(m) {
    clearTimeout(pending.get(m.id));
    pending.delete(m.id);
  }
  function flush(m) {
    cancel(m);
    if (!m.saved || !store) return;
    try {
      store.save(snapshot(m));
      m.saveError = false;
    } catch {
      m.saveError = true;
    }
  }
  function schedule(m) {
    if (m.saved && !pending.has(m.id)) pending.set(m.id, setTimeout(() => flush(m), 2500).unref());
  }
  function unlink(m) {
    m.historyId = void 0;
    m.shared = void 0;
  }
  function active(m) {
    const b = m.brief;
    if (b && (!m.granted || !m.plan || b.expires <= Date.now() || m.epochs.length !== b.epoch || m.state !== b.state)) m.brief = void 0;
    return m.brief;
  }
  function forget(m) {
    if (m.saved) {
      try {
        store.remove(m.id);
      } catch {
        reject("未能移除本机副本。请检查存储权限。");
      }
      cancel(m);
      m.saved = false;
      m.saveError = false;
      m.plan = void 0;
      m.brief = void 0;
      prompts.delete(m);
      outdated.delete(m);
      m.actions = void 0;
      m.actionVersion = randomUUID();
    }
    for (const other of entries.values()) if (other.historyId === m.id) unlink(other);
  }
  async function discover() {
    try {
      return await deps.listSources();
    } catch {
      reject("无法列出应用音源，请检查 Windows 音频服务和音源组件。");
    }
  }
  async function act(args, signal) {
    const check2 = () => {
      if (closed || signal.aborted) reject("操作已取消。");
    };
    check2();
    if (!args || typeof args !== "object" || Array.isArray(args)) reject();
    const { action, id, mic, title, sourceId, offset, rowId } = args;
    const exact = (...keys) => {
      if (Object.keys(args).some((k) => k !== "action" && !keys.includes(k))) reject();
    };
    if (action === "status") {
      exact();
      return { archiveError, ...rec ? { podcast: structuredClone(rec) } : {}, meetings: Array.from(entries.values(), (entry) => {
        const b = active(entry);
        const { rows, marks, epochs, target, worker, levels, shared, plan, brief, actions, ...info } = entry;
        const prompt = entry.state === "streaming" ? prompts.get(entry)?.current(Date.now()) : void 0;
        const response = entry.state === "streaming" ? prompts.get(entry)?.response(Date.now()) : void 0;
        return {
          ...info,
          ...b ? { briefRevision: b.revision } : {},
          ...response ? { response } : {},
          ...prompt ? { prompt: structuredClone(prompt) } : {},
          openTasks: actions?.filter((a) => a.kind === "task" && !a.done).length ?? 0,
          briefState: b?.card ? b.card.feedback ?? "ready" : b?.packet ? "read" : b ? "waiting" : entry.granted && outdated.has(entry) ? "outdated" : "",
          levels: { ...levels },
          markCount: marks.size,
          sharedCount: shared?.size ?? 0,
          count: rows.length,
          afterPause: epochs.at(-1) ?? 0
        };
      }).reverse() };
    }
    if (action === "sources" || action === "podcastSources") {
      exact();
      const podcast = action === "podcastSources";
      const { windowsLocalReady, windowsCaptureReady, offlineRehearsalReady, hints } = deps.preflight();
      let ready = podcast ? !!deps.podcastRoot && windowsCaptureReady : windowsLocalReady, targets = [];
      if (ready) try {
        targets = await discover();
      } catch {
        ready = false;
        hints.push("无法列出音源，请检查音频服务和音源组件。");
      }
      check2();
      for (const [key, c] of choices) if (c.expires < Date.now()) choices.delete(key);
      const sources = targets.slice(0, 128).map((target) => {
        const token = randomUUID();
        choices.set(token, { target, expires: Date.now() + 3e5, podcast });
        return { id: token, name: target.name, active: target.active };
      });
      while (choices.size > 512) choices.delete(choices.keys().next().value);
      return { ready, hints, sources, rehearsalReady: offlineRehearsalReady };
    }
    if (action === "podcastStart") {
      let event = function(e) {
        if (closed || rec !== view || ended) return;
        if (e.kind !== "recording" && e.kind !== "end") return;
        for (const key of ["durationMs", "remainingSeconds", "segment"]) {
          const n = e[key];
          if (typeof n === "number" && Number.isSafeInteger(n) && n >= 0) view[key] = n;
        }
        if (typeof e.dir === "string") view.dir = e.dir;
        if (typeof e.lowSpace === "boolean") view.lowSpace = e.lowSpace;
        if (e.kind === "end") {
          ended = true;
          normal = e.outcome === "stopped";
          view.state = "stopping";
          view.levels = void 0;
          if (!normal) view.notice = e.reason === "storage" ? "写入失败，请检查磁盘和未封存的片段。" : e.reason === "format" ? "双轨格式或时间异常，录音中断。" : "录音中断，请检查采集组件、音源、设备与保存目录。";
        } else if (view.state !== "stopping" && (e.state === "paused" || e.state === "connecting" || e.state === "recording")) {
          if (view.state === "pausing" && e.state !== "paused") return;
          view.state = e.state;
          view.levels = e.levels;
        }
      }, exit = function() {
        if (closed || rec !== view) return;
        ended = true;
        view.state = normal ? "stopped" : "interrupted";
        view.levels = void 0;
        if (!normal) view.notice ??= "进程意外退出，请核对录音目录。";
        recWorker = void 0;
        recTarget = void 0;
      };
      exact("sourceId", "recordConsent", "mic");
      if (!deps.podcastRoot || !deps.preflight().windowsCaptureReady || args.recordConsent !== true || mic !== true || typeof sourceId !== "string")
        reject("请检查采集组件并单独确认双轨录音授权。");
      const choice = choices.get(sourceId);
      if (!choice?.podcast || choice.expires < Date.now()) reject("请刷新录音音源。");
      choices.delete(sourceId);
      const prior = choice.target;
      const target = (await discover()).find((t) => t.pid === prior.pid && t.started === prior.started && t.name === prior.name);
      check2();
      if (!target) reject("录音目标已改变，请重新确认。");
      if (recWorker) reject("已有录音任务，请先停止。");
      if ([...entries.values()].some((m2) => m2.endedAt === void 0 && m2.target && m2.mic && m2.target.pid !== target.pid))
        reject("另一音源正在使用麦克风，请先结束对应转写。");
      const view = { id: randomUUID(), source: target.name, state: "connecting", durationMs: 0 };
      let normal = false, ended = false;
      try {
        recWorker = deps.launch({ type: "podcast", pid: target.pid, started: target.started, mic: true, recordConsent: true, parent: deps.podcastRoot() }, event, exit);
      } catch {
        reject("无法创建录音目录或启动录音进程。");
      }
      rec = view;
      recTarget = target;
      return { id: view.id };
    }
    if (action === "podcastPause" || action === "podcastResume" || action === "podcastStop") {
      exact("id");
      if (!rec || !recWorker || id !== rec.id || rec.state === "stopping") reject("请刷新录音状态。");
      if (action === "podcastPause" && rec.state === "recording") {
        rec.state = "pausing";
        recWorker.send("pause");
      } else if (action === "podcastResume" && rec.state === "paused") {
        rec.state = "connecting";
        recWorker.send("resume");
      } else if (action === "podcastStop") {
        rec.state = "stopping";
        recWorker.send("stop");
      } else reject("当前录音状态不支持该操作。");
      return { id: rec.id };
    }
    if (action === "start" || action === "rehearse") {
      let event = function(e) {
        if (closed || m2.endedAt !== void 0) return;
        if (e.kind === "state" && m2.state !== "stopping" && (e.state === "connecting" || e.state === "streaming" || e.state === "paused")) {
          m2.state = e.state;
          if (e.state !== "streaming") {
            prompts.delete(m2);
            m2.brief = void 0;
            outdated.delete(m2);
          }
          if (e.state === "paused" && m2.epochs.at(-1) !== m2.rows.length) m2.epochs.push(m2.rows.length);
          if (e.state !== "streaming") m2.levels = { remote: 0, mic: 0 };
          if (e.state === "paused") {
            windows.delete(m2);
            flush(m2);
          }
        } else if (e.kind === "level" && m2.state === "streaming" && (e.channel === "remote" || e.channel === "mic" && mic) && typeof e.value === "number" && Number.isFinite(e.value)) {
          m2.levels[e.channel] = Math.min(1, Math.max(0, e.value));
        } else if (rehearsal && e.kind === "progress" && typeof e.value === "number" && e.value <= 1 && e.value >= (m2.progress ?? 0)) {
          m2.progress = e.value;
        } else if (e.kind === "upsert" && e.row) {
          const { text, speaker, atMs } = e.row;
          if (typeof text !== "string" || !text.trim() || !Number.isSafeInteger(atMs) || atMs < 0 || !(speaker === "应用音频" || mic && speaker === "本机麦克风")) return;
          if (text.length > 16384 || m2.rows.length >= 1e5 || chars + text.length > 8e6) {
            if (!m2.notice) {
              m2.notice = "已达到单场内存上限，请导出记录。";
              m2.state = "stopping";
              m2.worker?.send("stop");
            }
            return;
          }
          chars += text.length;
          const row = { id: String(m2.rows.length + 1), text, speaker, atMs };
          reasoning(m2).push(row);
          m2.rows.push(row);
          const now = Date.now();
          const coach = m2.state === "streaming" ? prompts.get(m2) ?? intervention(m2.plan, m2.startedAt) : void 0;
          if (coach) {
            prompts.set(m2, coach);
            coach.push(row, now);
          }
          const b = active(m2);
          if (b && m2.plan) {
            const topic = m2.plan.topics[b.topic];
            const term = topic.keyword?.trim() || topic.title;
            const changed = /更正|说错|撤回|收回|改口|纠正|作废|不算数|已经回答|这回答了我的问题|我的问题已经得到解答|这个问题(?:已经)?解决了|下一个议题|下一题|换个话题|刚才.{0,10}有误|\b(?:retract|correction|next topic)\b/i.test(text);
            const relevant = coverage([row], term).count > 0;
            const response = coach?.response(now);
            const implicit = response?.inferred && response.ids.at(-1) === row.id && coverage([m2.rows[Number(response.ids[0]) - 1]], term).count > 0;
            const prompt = coach?.current(now);
            const superseded = prompt?.ids.at(-1) === row.id && (b.card ? b.card.quotes.some((q) => prompt.ids.includes(q.id)) : prompt.ids.some((id2) => Number(id2) <= b.through && coverage([m2.rows[Number(id2) - 1]], term).count > 0));
            if (changed || implicit || superseded || relevant && reasoningRole(text) !== "question") {
              m2.brief = void 0;
              outdated.add(m2);
            }
          }
          schedule(m2);
        } else if (e.kind === "recovery" && typeof e.notice === "string") m2.notice = e.notice;
        else if (e.kind === "end") {
          normal = e.outcome === "stopped";
          m2.state = "stopping";
        }
      }, exit = function() {
        if (closed || m2.endedAt !== void 0) return;
        m2.endedAt = Date.now();
        m2.state = normal ? "ended" : "interrupted";
        m2.levels = { remote: 0, mic: 0 };
        m2.worker = void 0;
        if (!normal) m2.notice ??= "本地识别意外中断，请核对音源、模型与授权后重新开始。";
        flush(m2);
      };
      const rehearsal = action === "rehearse";
      exact("mic", "title", ...rehearsal ? [] : ["sourceId", "consent"]);
      if (typeof mic !== "boolean" || typeof title !== "string" || !title.trim() || title.length > 60 || /[\x00-\x1f]/.test(title)) reject("请输入 1–60 字的会议名称并确认麦克风选项。");
      const health = deps.preflight();
      let target;
      if (rehearsal) {
        if (!health.offlineRehearsalReady) reject("离线演练尚未就绪。");
      } else {
        if (args.consent !== true || typeof sourceId !== "string" || !health.windowsLocalReady) reject("请先确认采集授权和本地环境。");
        const choice = choices.get(sourceId);
        if (!choice || choice.podcast || choice.expires < Date.now()) reject("音源选择已过期，请刷新。");
        choices.delete(sourceId);
        const prior = choice.target;
        target = (await discover()).find((t) => t.pid === prior.pid && t.started === prior.started && t.name === prior.name);
        check2();
        if (!target) reject("应用已退出或重新启动，请重新选择音源。");
      }
      const live = [...entries.values()].filter((m3) => m3.endedAt === void 0);
      if (target && mic && recTarget && recTarget.pid !== target.pid) reject("另一音源正在录音，请勿混用麦克风。");
      if (live.length >= 3) reject("最多同时运行三场会议。");
      if (entries.size >= 32) reject("请先导出并移除不再需要的会议。");
      if (target) for (const other of live) {
        if (other.target && mic && other.mic) reject("麦克风已由另一场会议占用。");
        if (other.target && overlap(target, other.target)) reject("音源进程树重叠，请选择独立应用。");
      }
      const m2 = {
        id: randomUUID(),
        title: title.trim(),
        mic,
        source: target?.name ?? "离线样本",
        target,
        rehearsal,
        granted: false,
        reads: 0,
        chars: 0,
        citations: [],
        saved: false,
        restored: false,
        saveError: false,
        startedAt: Date.now(),
        state: "connecting",
        rows: [],
        epochs: [],
        marks: /* @__PURE__ */ new Set(),
        levels: { remote: 0, mic: 0 }
      };
      let normal = false, chars = 0;
      entries.set(m2.id, m2);
      try {
        m2.worker = deps.launch(target ? { type: "start", pid: target.pid, started: target.started, mic } : { type: "rehearse", mic }, event, exit);
      } catch {
        entries.delete(m2.id);
        reject("无法启动本地识别进程。");
      }
      return { id: m2.id };
    }
    const m = typeof id === "string" ? entries.get(id) : void 0;
    if (!m) reject("会议不存在。");
    if (action === "dismissPrompt") {
      exact("id", "through");
      const coach = prompts.get(m);
      if (!coach || m.state !== "streaming" || typeof args.through !== "string" || coach.current(Date.now())?.ids.at(-1) !== args.through) reject();
      coach.clear();
      return {};
    }
    if (action === "bind") {
      exact("id", "sessionId");
      const session = args.sessionId;
      if (typeof session !== "string" || !session || session.length > 256 || /[\s\x00-\x1f\x7f]/.test(session)) reject();
      if (m.sessionId && m.sessionId !== session || [...entries.values()].some((other) => other !== m && other.sessionId === session))
        reject("会议或对话已绑定，请刷新后重试。");
      m.sessionId = session;
      flush(m);
      return { id: m.id };
    }
    if (action === "permission") {
      exact("id", "sessionId", "enabled");
      if (!m.sessionId || m.sessionId !== args.sessionId || typeof args.enabled !== "boolean") reject();
      if (args.enabled && m.reads >= 30) reject("本场读取次数已用完。");
      m.granted = args.enabled;
      if (!m.granted) {
        m.citations = [];
        m.brief = void 0;
        outdated.delete(m);
        unlink(m);
      }
      return {};
    }
    if (action === "persist") {
      exact("id", "enabled");
      if (typeof args.enabled !== "boolean") reject();
      if (!args.enabled) {
        forget(m);
        return {};
      }
      if (!store) reject("本机存储不可用，请检查配置目录与归档文件。");
      const prior = m.saved;
      m.saved = true;
      flush(m);
      if (m.saveError) {
        m.saved = prior;
        reject("本机保存失败，请检查磁盘与权限。");
      }
      return {};
    }
    if (action === "readActions") {
      exact("id");
      return { version: m.actionVersion ?? "", items: structuredClone(m.actions ?? []) };
    }
    if (action === "editAction") {
      exact("id", "version", "key", "item");
      const { key, item } = args;
      if (args.version !== (m.actionVersion ?? "")) reject("清单已变化，请重新打开后核对。");
      const items = [...m.actions ?? []];
      const index = items.findIndex((i) => i.key === key);
      if (key !== null && index < 0) reject();
      if (item === null) {
        if (index < 0) reject();
        items.splice(index, 1);
      } else {
        if (!item || typeof item !== "object" || Object.keys(item).some((k) => !["rowId", "kind", "text", "owner", "due", "done"].includes(k))) reject();
        const next = checkedItem({ ...item, key: key ?? randomUUID() }, m.rows);
        if (index < 0) {
          if (items.length >= 100) reject("每场最多 100 项。");
          items.push(next);
        } else items[index] = next;
      }
      const previous = m.actions;
      m.actions = items;
      flush(m);
      if (m.saveError) {
        m.actions = previous;
        reject("未能保存清单，已回退。");
      }
      m.actionVersion = randomUUID();
      return {};
    }
    if (action === "readPlan") {
      exact("id");
      return { plan: m.plan ? structuredClone(m.plan) : null };
    }
    if (action === "authorizeTopic") {
      exact("id", "sessionId", "version", "topic");
      const index = args.topic;
      if (!m.granted || !m.sessionId || args.sessionId !== m.sessionId || !m.plan || args.version !== m.plan.version || typeof index !== "number" || !Number.isInteger(index) || !m.plan.topics[index]?.title.trim() || m.reads >= 30 || !m.rows.length || !["streaming", "ended", "interrupted"].includes(m.state)) reject("请确认授权、发言和最新议程。");
      if (active(m)) reject("已有有效主持卡，请先清除或等待到期。");
      if (m.epochs.at(-1) === m.rows.length) reject("恢复后尚无新发言。");
      const topic = m.plan.topics[index];
      const selection = reasoning(m).select(topic.keyword?.trim() || topic.title);
      outdated.delete(m);
      m.brief = { topic: index, selection, revision: randomUUID(), ticket: randomUUID(), through: m.rows.length, expires: Date.now() + 3e5, epoch: m.epochs.length, state: m.state };
      return {};
    }
    if (action === "strategyView" || action === "strategyFeedback") {
      const b = active(m);
      if (!m.granted || !m.sessionId || args.sessionId !== m.sessionId) reject();
      if (action === "strategyFeedback") {
        exact("id", "sessionId", "ticket", "feedback");
        if (!b || args.ticket !== b.ticket) reject();
        if (args.feedback === "clear") {
          m.brief = void 0;
          return {};
        }
        if (!b.card || b.card.feedback || !(args.feedback === "used" || args.feedback === "dismissed")) reject();
        b.card.feedback = args.feedback;
      } else exact("id", "sessionId");
      return { view: b ? structuredClone({ revision: b.revision, ticket: b.ticket, topic: m.plan.topics[b.topic].title, through: b.through, expires: b.expires, card: b.card }) : null };
    }
    if (action === "savePlan") {
      exact("id", "plan");
      const next = validatePlan(args.plan);
      if (!m.saved || !store || next.version !== (m.plan?.version ?? 0) + 1) reject("请先保存本场会议，或重新读取最新议程。");
      const old = m.plan;
      m.plan = next;
      flush(m);
      if (m.saveError) {
        m.plan = old;
        reject("本机保存失败。");
      }
      prompts.delete(m);
      outdated.delete(m);
      m.brief = void 0;
      return { version: next.version };
    }
    if (action === "minutes") {
      exact("id");
      return { items: minutes(m.rows, m.epochs) };
    }
    if (action === "share") {
      exact("id", "sessionId", "historyId");
      if (!m.granted || !m.sessionId || args.sessionId !== m.sessionId) reject();
      if (args.historyId === null) {
        unlink(m);
        return {};
      }
      const other = typeof args.historyId === "string" ? entries.get(args.historyId) : void 0;
      if (!other || other === m || !other.saved || !other.endedAt || !other.marks.size) reject();
      m.historyId = other.id;
      m.shared = new Set(other.marks);
      return {};
    }
    if (action === "followUp") {
      exact("id", "historyId", "version", "markVersion");
      const prev = typeof args.historyId === "string" ? entries.get(args.historyId) : void 0;
      if (!prev || prev === m || !prev.saved || !prev.endedAt || prev.endedAt > m.startedAt || prev.saveError || args.version !== (prev.actionVersion ?? "") || args.markVersion !== (prev.markVersion ?? 0)) reject();
      const tasks = (prev.actions ?? []).filter((a) => a.kind === "task" && !a.done).map(({ rowId: rowId2, text, owner, due }) => ({ rowId: rowId2, text, owner, due }));
      const questions = prev.rows.filter((r) => prev.marks.has(r.id) && /[?？]|如何|能否|为什么|怎么办/u.test(r.text));
      return { tasks, total: questions.length, questions: questions.slice(-8).map((r) => ({ rowId: r.id, text: r.text.length > 300 ? r.text.slice(0, 300) + "…" : r.text })) };
    }
    if (action === "compareMarked") {
      exact("id", "historyId", "term", "version");
      const other = typeof args.historyId === "string" ? entries.get(args.historyId) : void 0;
      const term = args.term;
      if (!other || other === m || !other.saved || !other.endedAt || !other.marks.size || args.version !== (other.markVersion ?? 0) || typeof term !== "string" || !term.trim() || term.length > 80) reject();
      const marked = other.rows.filter((r) => other.marks.has(r.id));
      const { hits, count } = coverage(marked, term);
      return { total: marked.length, count, items: hits.map((r) => ({ id: r.id, atMs: r.atMs, text: r.text.slice(0, 500), truncated: r.text.length > 500 })) };
    }
    if (action === "review") {
      exact("id");
      const from = Math.max(0, m.rows.length - 200);
      let epoch = 0;
      const rows = m.rows.slice(from).map((r, i) => {
        while (epoch < m.epochs.length && m.epochs[epoch] <= i + from) epoch++;
        return { ...r, segment: r.id, revision: 1, topic: String(epoch) };
      }).sort((a, b) => a.atMs - b.atMs);
      return { items: links({ rows, gaps: [] }).map((link) => ({ question: link.question.segment, response: link.response?.segment })) };
    }
    if (action === "rows") {
      exact("id", "offset");
      if (typeof offset !== "number" || !Number.isSafeInteger(offset) || offset < 0 || offset > m.rows.length) reject();
      const rows = [];
      let size = 0;
      for (let i = offset; i < m.rows.length && rows.length < 200 && size < 48e3; i++) {
        rows.push({ ...m.rows[i] });
        size += m.rows[i].text.length;
      }
      return { rows, more: offset + rows.length < m.rows.length, bookmarks: [...m.marks] };
    }
    if (action === "bookmark") {
      exact("id", "rowId");
      if (typeof rowId !== "string" || m.rows[Number(rowId) - 1]?.id !== rowId) reject();
      if (!m.marks.delete(rowId)) m.marks.add(rowId);
      m.markVersion = (m.markVersion ?? 0) + 1;
      if (!m.marks.has(rowId)) {
        for (const entry of entries.values()) if (entry.historyId === id) {
          entry.shared?.delete(rowId);
          if (!entry.shared?.size) unlink(entry);
        }
      }
      flush(m);
      return {};
    }
    exact("id");
    if (action === "delete" && m.endedAt !== void 0) {
      forget(m);
      entries.delete(m.id);
      return {};
    }
    if (!m.worker || m.state === "stopping") reject("会议正在结束或已结束。");
    if (action === "stop") m.state = "stopping";
    else if (action === "resume" && m.state === "paused") m.state = "connecting";
    else if (action !== "pause" || m.state !== "streaming") reject("当前状态不允许该操作。");
    m.worker.send(action);
    return {};
  }
  function query(sessionId, args, signal) {
    if (closed || signal.aborted || typeof sessionId !== "string" || !sessionId) reject("当前对话无读取权限。");
    const m = [...entries.values()].find((entry) => entry.sessionId === sessionId);
    if (!m?.granted) reject("当前对话无读取权限。请在对应 Friday 右栏确认授权。");
    const b = active(m);
    if (args?.action === "suggest") {
      if (!b?.packet || b.card || b.ticket !== args.ticket || Object.keys(args).some((k) => !["action", "ticket", "finding", "question", "quotes"].includes(k))) reject();
      const { finding, question: question2, quotes } = args;
      const clean = (s, n) => typeof s === "string" && !!s.trim() && s.length <= n && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
      if (!clean(finding, 300) || !clean(question2, 180) || !Array.isArray(quotes) || !quotes.length || quotes.length > 3) reject();
      const seen = /* @__PURE__ */ new Set();
      const checked = Array.from(quotes, (q) => {
        const { id, text } = q ?? {};
        const row = b.packet.items.find((r) => r.id === id);
        if (!row || seen.has(id) || !clean(text, 120) || text.trim().length < Math.min(4, row.text.trim().length) || !row.text.includes(text)) reject("请逐字引用本次 strategy 返回的不同发言。");
        seen.add(id);
        return { id, text };
      });
      const coach = prompts.get(m), prompt = coach?.current(Date.now());
      if (prompt?.ids.some((id) => seen.has(id))) {
        if (Number(prompt.ids.at(-1)) > b.through) {
          m.brief = void 0;
          outdated.add(m);
          reject("已有更新的追问依据，请重新核对。");
        }
        coach?.clear();
      }
      b.card = { finding, question: question2, quotes: checked };
      b.packet = void 0;
      return { items: [], scope: "submitted", through: b.through, newLines: m.rows.length - b.through };
    }
    if (m.reads >= 30) reject("本场读取次数已用完。");
    if (args?.action === "strategy") {
      if (!b || b.packet || b.card || !m.plan || Object.keys(args).length !== 1) reject("请在右栏重新授权单个议题。");
      const topic = m.plan.topics[b.topic];
      const start = Math.max(m.epochs.at(-1) ?? 0, b.through - 200);
      const rows = m.rows.slice(start, b.through);
      const { selected, related } = b.selection;
      const packet = evidence(rows, selected, [], { action: "marked" });
      if (!packet.items.length) reject("当前连续片段没有证据。");
      packet.truncated ||= packet.items.length < b.through;
      b.packet = packet;
      m.reads++;
      m.citations = packet.items.map((r) => r.id);
      m.chars += packet.items.reduce((sum, r) => sum + r.text.length, 0);
      flush(m);
      if (m.saveError) {
        m.granted = false;
        m.brief = void 0;
        unlink(m);
        reject("读取计数保存失败，已撤销授权。");
      }
      return {
        ...structuredClone(packet),
        scope: "strategy",
        ticket: b.ticket,
        goal: m.plan.goal,
        topic: topic.title,
        through: b.through,
        related: m.citations.filter((id) => related.has(id)),
        hasPauses: !!m.epochs.length,
        interrupted: m.state === "interrupted",
        readsRemaining: 30 - m.reads,
        guidance: "目标和议题仅为背景。related 是词组线索。以下角色仅按返回文字猜测：" + packet.items.map((r) => `#${r.id}:${reasoningRole(r.text)}`).join("、") + "。先核对更正和反例，再比较观点的适用条件、论据和未回答部分。finding 写明观察、不确定性及为何追问、换角度或收尾；question 给一句可直接说的主持问题。比较两条发言时逐条引用。不能从缺少摘录推断无人回答，不推断身份。证据不足时不提交。"
      };
    }
    const history = args?.action === "history";
    const source = history ? entries.get(m.historyId ?? "") : m;
    if (!source || history && (!source.saved || !m.shared?.size || Object.keys(args).some((k) => k !== "action" && k !== "limit"))) reject("没有可读取的历史标记。");
    const result = history ? evidence(source.rows, m.shared, source.epochs, { ...args, action: "marked" }) : evidence(m.rows, m.marks, m.epochs, args);
    m.reads++;
    m.chars += result.items.reduce((sum, row) => sum + row.text.length, 0);
    m.citations = history ? [] : result.items.map((row) => row.id);
    if (m.saved) {
      flush(m);
      if (m.saveError) {
        m.granted = false;
        m.brief = void 0;
        unlink(m);
        reject("读取计数保存失败，已撤销授权。");
      }
    }
    return { ...result, scope: history ? "history" : "current", readsRemaining: 30 - m.reads, interrupted: source.state === "interrupted", hasPauses: source.epochs.length > 0 };
  }
  return { act, query, dispose() {
    closed = true;
    recWorker?.send("stop");
    for (const m of entries.values()) {
      if (pending.has(m.id)) flush(m);
      m.worker?.dispose();
    }
    entries.clear();
    choices.clear();
  } };
}

// src/archive.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { dirname, join, resolve } from "node:path";
var uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
var maxBytes = 32 * 1024 * 1024;
function check(ok) {
  if (!ok) throw new Error("Friday 会议归档无效或无法安全访问。");
}
function ensureDirectory(path) {
  const parent = dirname(path);
  if (parent !== path) ensureDirectory(parent);
  if (!lstatSync(path, { throwIfNoEntry: false })) mkdirSync(path, { mode: 448 });
  const info = lstatSync(path);
  check(info.isDirectory() && !info.isSymbolicLink());
  return info;
}
function parse(bytes2, id) {
  try {
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes2));
    check(value?.id === id);
    return value;
  } catch {
    throw new Error("Friday 会议归档损坏。");
  }
}
function archive(dir) {
  const root = resolve(dir);
  function prepare() {
    const info = ensureDirectory(root);
    check(process.platform === "win32" || (info.mode & 511) === 448);
  }
  function file(id) {
    check(typeof id === "string" && uuid.test(id));
    return join(root, `${id}.json`);
  }
  function read(id) {
    const path = file(id);
    const prior = lstatSync(path, { throwIfNoEntry: false });
    if (!prior) return void 0;
    check(prior.isFile() && prior.nlink === 1 && prior.size <= maxBytes);
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const info = fstatSync(fd);
      check(info.isFile() && info.nlink === 1 && info.dev === prior.dev && info.ino === prior.ino);
      check(info.size === prior.size);
      const bytes2 = Buffer.alloc(info.size);
      for (let offset = 0; offset < bytes2.length; ) {
        const n = readSync(fd, bytes2, offset, bytes2.length - offset, null);
        check(n > 0);
        offset += n;
      }
      check(fstatSync(fd).size === info.size);
      return parse(bytes2, id);
    } finally {
      closeSync(fd);
    }
  }
  function files() {
    return readdirSync(root).filter((name) => name.endsWith(".json") && uuid.test(name.slice(0, -5)));
  }
  return {
    load() {
      prepare();
      const names = files();
      check(names.length <= 32);
      return names.map((name) => {
        const value = read(name.slice(0, -5));
        check(value !== void 0);
        return value;
      });
    },
    save(value) {
      const id = value.id;
      const path = file(id);
      const bytes2 = Buffer.from(JSON.stringify(value));
      check(bytes2.length <= maxBytes);
      parse(bytes2, id);
      prepare();
      const tmp = join(root, `${randomUUID2()}.tmp`);
      const fd = openSync(tmp, "wx", 384);
      try {
        try {
          writeFileSync(fd, bytes2);
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        if (read(id) === void 0) check(files().length < 32);
        renameSync(tmp, path);
      } catch (error) {
        unlinkSync(tmp);
        throw error;
      }
    },
    remove(id) {
      const path = file(id);
      prepare();
      if (read(id) !== void 0) unlinkSync(path);
    }
  };
}

// src/local-host.ts
import { join as join4, isAbsolute as isAbsolute2 } from "node:path";
import { mkdirSync as mkdirSync2 } from "node:fs";
import { homedir } from "node:os";

// src/sources.ts
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
var binary = fileURLToPath(new URL("../.local/Sources.exe", import.meta.url));
var validId = (id) => typeof id === "number" && Number.isInteger(id) && id > 0 && id <= 2147483647;
var invalid2 = () => Error("音频会话信息无效，请刷新。");
function parseSources(text) {
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    throw invalid2();
  }
  if (!Array.isArray(rows)) throw invalid2();
  const ids = /* @__PURE__ */ new Set();
  const sources = [];
  for (const row of rows) {
    const { pid, started, name, active, ancestors } = row ?? {};
    if (!validId(pid) || ids.has(pid) || typeof started !== "string" || !/^[1-9]\d{16,17}$/.test(started) || typeof name !== "string" || !name.trim() || name.length > 259 || /[\\/:*?"<>|\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name) || typeof active !== "boolean" || !Array.isArray(ancestors) || !ancestors.every(validId) || (/* @__PURE__ */ new Set([pid, ...ancestors])).size !== ancestors.length + 1) throw invalid2();
    ids.add(pid);
    sources.push({ pid, started, name, active, ancestors });
  }
  return sources.sort((a, b) => Number(b.active) - Number(a.active) || a.pid - b.pid);
}
async function listSources() {
  if (process.platform !== "win32") throw Error("仅支持 Windows 音频会话。");
  let text;
  try {
    const result = await promisify(execFile)(binary, [], {
      windowsHide: true,
      timeout: 8e3,
      maxBuffer: 1024 * 1024,
      encoding: "utf8",
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR }
    });
    text = result.stdout;
  } catch {
    throw Error("无法列出音频会话，请检查本地组件后重试。");
  }
  return parseSources(text);
}

// src/supervisor.ts
import processes from "node:child_process";
import { accessSync, constants as constants2 } from "node:fs";
import { delimiter, isAbsolute, join as join2 } from "node:path";
function externalNode() {
  const windows = process.platform === "win32";
  const dirs = (process.env.PATH ?? "").split(delimiter);
  if (windows && process.env.ProgramFiles) dirs.push(join2(process.env.ProgramFiles, "nodejs"));
  for (const dir of dirs) {
    if (!isAbsolute(dir)) continue;
    const exe = join2(dir, windows ? "node.exe" : "node");
    try {
      accessSync(exe, constants2.X_OK);
      return exe;
    } catch {
    }
  }
  throw Error("Node unavailable");
}
function launch(start, event, exit) {
  let child;
  let closed = false, ended = false, stopping = false, terminating = false;
  let timeout;
  function terminate() {
    if (closed || terminating || !child?.pid) return;
    terminating = true;
    child.kill("SIGKILL");
  }
  function finish() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    process.off("exit", terminate);
    try {
      if (!ended) event({ kind: "end", outcome: "interrupted" });
    } finally {
      exit();
    }
  }
  function post(message) {
    if (closed || terminating || !child) return;
    if (!child.connected) return terminate();
    try {
      child.send(message, (error) => {
        if (error) terminate();
      });
    } catch {
      terminate();
    }
  }
  function send(type) {
    if (closed || stopping || terminating || !child) return;
    if (start.type === "podcast") {
      clearTimeout(timeout);
      timeout = setTimeout(terminate, 2e4);
    }
    if (type === "stop") {
      stopping = true;
      clearTimeout(timeout);
      timeout = setTimeout(terminate, 12e3);
    }
    post({ type });
  }
  try {
    const worker = start.type === "podcast" ? "../src/podcast-worker.ts" : "../src/companion-worker.ts";
    child = processes.fork(new URL(worker, import.meta.url), [], {
      execPath: externalNode(),
      execArgv: [],
      windowsHide: true,
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: { SystemRoot: process.env.SystemRoot, WINDIR: process.env.WINDIR }
    });
  } catch {
    queueMicrotask(finish);
    return { send, dispose: terminate };
  }
  process.once("exit", terminate);
  child.once("close", finish);
  child.once("exit", () => setImmediate(finish));
  child.on("error", terminate);
  child.once("disconnect", () => {
    if (!closed && !ended) terminate();
  });
  timeout = setTimeout(terminate, 45e3);
  child.on("message", (message) => {
    if (closed || terminating || ended || !message || typeof message !== "object" || Array.isArray(message)) return;
    const row = message;
    if (typeof row.kind !== "string") return;
    if (!stopping) clearTimeout(timeout);
    if (!stopping && start.type === "podcast" && row.kind !== "end" && row.state !== "paused") timeout = setTimeout(terminate, 2e4);
    if (row.kind === "end") {
      ended = true;
      if (!stopping) timeout = setTimeout(terminate, 12e3);
      stopping = true;
    }
    event(row);
  });
  post(start);
  return { send, dispose: terminate };
}

// scripts/preflight.ts
import { accessSync as accessSync2, constants as constants3, readdirSync as readdirSync2, statSync } from "node:fs";
import { createRequire } from "node:module";
import { release } from "node:os";
import { join as join3 } from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";

// src/local-asr.ts
import { fileURLToPath as fileURLToPath2 } from "node:url";
var modelDir = fileURLToPath2(new URL("../.local/sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05/", import.meta.url));

// scripts/preflight.ts
function bytes(file) {
  try {
    const info = statSync(file);
    accessSync2(file, constants3.R_OK);
    return info.isFile() ? info.size : 0;
  } catch {
    return 0;
  }
}
function hasModel(dir) {
  if (/^[\\/]{2}/.test(dir)) return false;
  try {
    const names = readdirSync2(dir);
    return bytes(join3(dir, "tokens.txt")) > 0 && ["encoder", "decoder", "joiner"].every((prefix) => {
      const files = names.filter((name) => name.startsWith(prefix) && name.endsWith(".onnx"));
      return files.length === 1 && bytes(join3(dir, files[0])) > 0;
    });
  } catch {
    return false;
  }
}
function hasDependency() {
  try {
    const entry = createRequire(new URL("../src/local-decoder.ts", import.meta.url)).resolve("sherpa-onnx-node");
    const os = process.platform === "win32" ? "win" : process.platform;
    const addon = createRequire(entry).resolve(`sherpa-onnx-${os}-${process.arch}/sherpa-onnx.node`);
    return bytes(entry) > 0 && bytes(addon) > 0;
  } catch {
    return false;
  }
}
function preflight({
  platform = process.platform,
  node = process.versions.node,
  osRelease = release(),
  local = fileURLToPath3(new URL("../.local/", import.meta.url)),
  dir = process.env.FRIDAY_ASR_DIR || modelDir,
  asrDependency = hasDependency()
} = {}) {
  const [major, minor] = node.split(".").map(Number);
  const nodeSupported = major > 24 || major === 24 && minor >= 2;
  const windows = platform === "win32";
  const windowsBuild = windows ? Number(osRelease.split(".")[2]) || null : null;
  const capturePresent = bytes(join3(local, "Capture.exe")) > 0;
  const modelFiles = hasModel(dir);
  const size = bytes(join3(local, "test-zh.pcm"));
  const syntheticSample = size > 0 && size % 2 === 0 && size < 30 * 32e3;
  const windowsCaptureReady = nodeSupported && windowsBuild !== null && windowsBuild >= 20348 && capturePresent;
  const windowsLocalReady = windowsCaptureReady && asrDependency && modelFiles;
  const offlineRehearsalReady = nodeSupported && asrDependency && modelFiles && syntheticSample;
  const hints = [];
  if (!nodeSupported) hints.push("请使用 Node 24.2 或更高版本。");
  if (!windows) hints.push("此平台不支持 Windows 进程采集，可单独进行离线演练。");
  else {
    if (!windowsBuild || windowsBuild < 20348) hints.push("请确认 Windows 内部版本至少为 20348。");
    if (!capturePresent) hints.push("请按音频指南运行 build.ps1 构建采集组件。");
  }
  if (!asrDependency) hints.push("请安装 sherpa-onnx-node 及匹配当前平台架构的可选原生包。");
  if (!modelFiles) hints.push("请检查本地模型目录或 FRIDAY_ASR_DIR：需要 tokens.txt 和各一个 encoder、decoder、joiner ONNX 文件。");
  if (!syntheticSample) hints.push("请准备不足 30 秒的 16 kHz 单声道 PCM16 LE 合成样本，Windows 可用 sample-zh.ps1 生成。");
  return {
    staticOnly: true,
    node,
    nodeSupported,
    platform,
    windowsBuild,
    capturePresent,
    asrDependency,
    modelFiles,
    syntheticSample,
    windowsCaptureReady,
    windowsLocalReady,
    offlineRehearsalReady,
    hints
  };
}
if (false) {
  if (process.argv.length !== 2) {
    console.error("Friday: 会前检查不接受参数。");
    process.exitCode = 2;
  } else {
    const report = preflight();
    console.log(JSON.stringify(report));
    if (!report.offlineRehearsalReady || report.platform === "win32" && !report.windowsLocalReady) process.exitCode = 1;
  }
}

// src/local-host.ts
function localHost(profile) {
  const store = profile && isAbsolute2(profile) ? archive(join4(profile, "data", "friday")) : void 0;
  const podcastRoot = () => {
    const dir = join4(homedir(), "Friday Podcasts");
    mkdirSync2(dir, { recursive: true, mode: 448 });
    return dir;
  };
  return companion({ launch, listSources, store, podcastRoot, preflight: () => preflight({ dir: modelDir }) });
}
export {
  PanelError,
  localHost
};
