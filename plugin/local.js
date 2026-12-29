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

// src/local-center.ts
var PanelError = class extends Error {
};
function reject(message = "请求无效，请刷新后重试。") {
  throw new PanelError(message);
}
var overlap = (a, b) => a.pid === b.pid || a.ancestors.includes(b.pid) || b.ancestors.includes(a.pid);
function companion(deps) {
  const entries = /* @__PURE__ */ new Map();
  const choices = /* @__PURE__ */ new Map();
  let closed = false;
  async function discover() {
    try {
      return await deps.listSources();
    } catch {
      reject("无法列出应用音源，请检查 Windows 音频服务和音源组件。");
    }
  }
  async function act(args, signal) {
    const check = () => {
      if (closed || signal.aborted) reject("操作已取消。");
    };
    check();
    if (!args || typeof args !== "object" || Array.isArray(args)) reject();
    const { action, id, mic, title, sourceId, offset, rowId } = args;
    const exact = (...keys) => {
      if (Object.keys(args).some((k) => k !== "action" && !keys.includes(k))) reject();
    };
    if (action === "status") {
      exact();
      return { meetings: Array.from(entries.values(), ({ rows, marks, epochs, target, worker, levels, ...info }) => ({ ...info, levels: { ...levels }, count: rows.length })).reverse() };
    }
    if (action === "sources") {
      exact();
      const { windowsLocalReady, offlineRehearsalReady, hints } = deps.preflight();
      let ready = windowsLocalReady, targets = [];
      if (ready) try {
        targets = await discover();
      } catch {
        ready = false;
        hints.push("无法列出音源，请检查音频服务和音源组件。");
      }
      check();
      for (const [key, c] of choices) if (c.expires < Date.now()) choices.delete(key);
      const sources = targets.slice(0, 128).map((target) => {
        const token = randomUUID();
        choices.set(token, { target, expires: Date.now() + 3e5 });
        return { id: token, name: target.name, active: target.active };
      });
      while (choices.size > 512) choices.delete(choices.keys().next().value);
      return { ready, hints, sources, rehearsalReady: offlineRehearsalReady };
    }
    if (action === "start" || action === "rehearse") {
      let event = function(e) {
        if (closed || m2.endedAt !== void 0) return;
        if (e.kind === "state" && m2.state !== "stopping" && (e.state === "connecting" || e.state === "streaming" || e.state === "paused")) {
          m2.state = e.state;
          if (e.state === "paused" && m2.epochs.at(-1) !== m2.rows.length) m2.epochs.push(m2.rows.length);
          if (e.state !== "streaming") m2.levels = { remote: 0, mic: 0 };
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
          m2.rows.push({ id: String(m2.rows.length + 1), text, speaker, atMs });
        } else if (e.kind === "recovery" && typeof e.notice === "string") m2.notice = e.notice;
        else if (e.kind === "end") {
          normal = e.outcome === "stopped";
          m2.state = "stopping";
        }
      }, exit = function() {
        m2.endedAt = Date.now();
        m2.state = normal ? "ended" : "interrupted";
        m2.levels = { remote: 0, mic: 0 };
        m2.worker = void 0;
        if (!normal) m2.notice ??= "本地识别意外中断，请核对音源、模型与授权后重新开始。";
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
        if (!choice || choice.expires < Date.now()) reject("音源选择已过期，请刷新。");
        choices.delete(sourceId);
        const prior = choice.target;
        target = (await discover()).find((t) => t.pid === prior.pid && t.started === prior.started && t.name === prior.name);
        check();
        if (!target) reject("应用已退出或重新启动，请重新选择音源。");
      }
      const live = [...entries.values()].filter((m3) => m3.endedAt === void 0);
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
    if (action === "bind") {
      exact("id", "sessionId");
      const session = args.sessionId;
      if (typeof session !== "string" || !session || session.length > 256 || /[\s\x00-\x1f\x7f]/.test(session)) reject();
      if (m.sessionId && m.sessionId !== session || [...entries.values()].some((other) => other !== m && other.sessionId === session))
        reject("会议或对话已绑定，请刷新后重试。");
      m.sessionId = session;
      return { id: m.id };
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
      return {};
    }
    exact("id");
    if (action === "delete" && m.endedAt !== void 0) {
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
  return { act, dispose() {
    closed = true;
    for (const m of entries.values()) m.worker?.dispose();
    entries.clear();
    choices.clear();
  } };
}

// src/sources.ts
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
var binary = fileURLToPath(new URL("../.local/Sources.exe", import.meta.url));
var validId = (id) => typeof id === "number" && Number.isInteger(id) && id > 0 && id <= 2147483647;
var invalid = () => Error("音频会话信息无效，请刷新。");
function parseSources(text) {
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    throw invalid();
  }
  if (!Array.isArray(rows)) throw invalid();
  const ids = /* @__PURE__ */ new Set();
  const sources = [];
  for (const row of rows) {
    const { pid, started, name, active, ancestors } = row ?? {};
    if (!validId(pid) || ids.has(pid) || typeof started !== "string" || !/^[1-9]\d{16,17}$/.test(started) || typeof name !== "string" || !name.trim() || name.length > 259 || /[\\/:*?"<>|\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name) || typeof active !== "boolean" || !Array.isArray(ancestors) || !ancestors.every(validId) || (/* @__PURE__ */ new Set([pid, ...ancestors])).size !== ancestors.length + 1) throw invalid();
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
import { accessSync, constants } from "node:fs";
import { delimiter, isAbsolute, join } from "node:path";
function externalNode() {
  const windows = process.platform === "win32";
  const dirs = (process.env.PATH ?? "").split(delimiter);
  if (windows && process.env.ProgramFiles) dirs.push(join(process.env.ProgramFiles, "nodejs"));
  for (const dir of dirs) {
    if (!isAbsolute(dir)) continue;
    const exe = join(dir, windows ? "node.exe" : "node");
    try {
      accessSync(exe, constants.X_OK);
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
    if (type === "stop") {
      stopping = true;
      clearTimeout(timeout);
      timeout = setTimeout(terminate, 12e3);
    }
    post({ type });
  }
  try {
    child = processes.fork(new URL("../src/companion-worker.ts", import.meta.url), [], {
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
import { accessSync as accessSync2, constants as constants2, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { release } from "node:os";
import { join as join2 } from "node:path";
import { fileURLToPath as fileURLToPath3 } from "node:url";

// src/local-asr.ts
import { fileURLToPath as fileURLToPath2 } from "node:url";
var modelDir = fileURLToPath2(new URL("../.local/sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05/", import.meta.url));

// scripts/preflight.ts
function bytes(file) {
  try {
    const info = statSync(file);
    accessSync2(file, constants2.R_OK);
    return info.isFile() ? info.size : 0;
  } catch {
    return 0;
  }
}
function hasModel(dir) {
  if (/^[\\/]{2}/.test(dir)) return false;
  try {
    const names = readdirSync(dir);
    return bytes(join2(dir, "tokens.txt")) > 0 && ["encoder", "decoder", "joiner"].every((prefix) => {
      const files = names.filter((name) => name.startsWith(prefix) && name.endsWith(".onnx"));
      return files.length === 1 && bytes(join2(dir, files[0])) > 0;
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
  const capturePresent = bytes(join2(local, "Capture.exe")) > 0;
  const modelFiles = hasModel(dir);
  const size = bytes(join2(local, "test-zh.pcm"));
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
function localHost() {
  return companion({ launch, listSources, preflight: () => preflight({ dir: modelDir }) });
}
export {
  PanelError,
  localHost
};
