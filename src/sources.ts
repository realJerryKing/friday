import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

export type Source = {pid:number, started:string, name:string, active:boolean, ancestors:number[]};
const binary = fileURLToPath(new URL('../.local/Sources.exe',import.meta.url));
const validId = (id:unknown):id is number => typeof id==='number' && Number.isInteger(id) && id>0 && id<=2147483647;
const invalid = ()=>Error('音频会话信息无效，请刷新。');

export function parseSources(text:string):Source[] {
  let rows:unknown;
  try { rows = JSON.parse(text); } catch { throw invalid(); }
  if (!Array.isArray(rows)) throw invalid();
  const ids = new Set<number>();
  const sources:Source[] = [];
  for (const row of rows) {
    const {pid,started,name,active,ancestors} = row ?? {};
    if (!validId(pid) || ids.has(pid) || typeof started!=='string' || !/^[1-9]\d{16,17}$/.test(started) ||
        typeof name!=='string' || !name.trim() || name.length>259 || /[\\/:*?"<>|\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name) ||
        typeof active!=='boolean' || !Array.isArray(ancestors) || !ancestors.every(validId) ||
        new Set([pid,...ancestors]).size!==ancestors.length+1) throw invalid();
    ids.add(pid);
    sources.push({pid,started,name,active,ancestors});
  }
  return sources.sort((a,b)=>Number(b.active)-Number(a.active) || a.pid-b.pid);
}

export async function listSources():Promise<Source[]> {
  if (process.platform!=='win32') throw Error('仅支持 Windows 音频会话。');
  let text:string;
  try {
    const result = await promisify(execFile)(binary,[],{
      windowsHide:true, timeout:8000, maxBuffer:1024*1024, encoding:'utf8',
      env:{SystemRoot:process.env.SystemRoot, WINDIR:process.env.WINDIR},
    });
    text = result.stdout;
  } catch { throw Error('无法列出音频会话，请检查本地组件后重试。'); }
  return parseSources(text);
}
