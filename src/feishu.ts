import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';

const exec = promisify(execFile);
export type Cli = (args: string[], signal?: AbortSignal) => Promise<string>;
export type Meeting = { id: string; meeting_no?: string; topic?: string; [key: string]: unknown };
export type MeetingEvents = { meeting: Meeting; identity: unknown; events: unknown[]; has_more: boolean; page_token?: string; warnings?: unknown[] };
export type LiveSpeech = { id: string; type: 'speech'; segment: string; revision: number; atMs: number; speaker: string; text: string };

export class PlatformError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

// Do not print raw CLI errors: they can contain identifiers, argv or meeting text.
function failure(raw: string) {
  const code = Number(raw.match(/\b(12000[124]|1210(?:03|16)|10005|2000[12]|99991672)\b/)?.[1] ?? 0);
  if (code === 20001 || raw.includes('meeting_status_MEETING_END')) return new PlatformError(20001, '会议已结束');
  if (code === 10005 || code === 120004 || /bot is not in (the )?meeting/i.test(raw)) return new PlatformError(120004, '机器人不在会议中，请检查等候室与参会列表');
  if (code === 120002 || code === 121016) return new PlatformError(code, '请主持人开启 AI 总结及允许智能体加入会议');
  if (code === 121003) return new PlatformError(code, '检查会议号、会议是否开始、密码、审批及会控设置');
  if (code === 99991672 || /missing_scopes|missing required scope/i.test(raw)) return new PlatformError(99991672, '检查应用权限 vc:meeting.bot.join:write、发布与数据范围');
  if (!code && /\b(ETIMEDOUT|ECONNRESET|EAI_AGAIN|HTTP 50[234]|i\/o timeout)\b/i.test(raw)) {
    return new PlatformError(-2, '读取服务暂时不可用');
  }
  return new PlatformError(code, 'Feishu CLI request failed; inspect CLI logs locally without sharing tokens or meeting content');
}

function unpack<T>(text: string): T {
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('Feishu CLI returned invalid JSON'); }
  if (!value || typeof value !== 'object' || value.ok === false || value.error || value.code || value.dry_run) throw failure(text);
  if (typeof value.identity === 'string' && value.identity !== 'bot') throw new Error('Unexpected CLI identity');
  return value.data ?? value;
}

export function meetingNumber(target: string) {
  if (/^\d{9}$/.test(target)) return target;
  const match = /^https:\/\/(?:[a-z0-9-]+\.)*feishu\.cn\/j\/(\d{9})\/?(?:[?#].*)?$/i.exec(target);
  if (!match) throw new Error('Meeting number must be exactly 9 digits or a Feishu /j/ link');
  return match[1];
}

export function createFeishuMeeting(cli: Cli, sinceMs?: number) {
  let id: string | undefined;
  let cursor: string | undefined;
  let joined: Meeting | undefined;
  let busy = false;
  return {
    async join(target: string): Promise<Meeting> {
      const number = meetingNumber(target);
      if (id || busy) throw new Error('Already joined or joining a meeting');
      busy = true;
      try {
        const response = unpack<{meeting?:Meeting}>(await cli(['vc','+meeting-join','--as','bot','--meeting-number',number,'--format','json']));
        const meeting = response.meeting;
        if (typeof meeting?.id !== 'string' || !/^\d{10,32}$/.test(meeting.id)) throw new Error('Feishu returned an invalid meeting ID');
        if (meeting.meeting_no && meeting.meeting_no !== number) throw new Error('Meeting number mismatch');
        id = meeting.id;
        joined = meeting;
        cursor = undefined;
        return meeting;
      } finally { busy = false; }
    },
    async events(signal?: AbortSignal): Promise<MeetingEvents> {
      if (!id || busy) throw new Error('Not in a meeting');
      const current = id;
      const args = ['vc','+meeting-events','--as','bot','--meeting-id',id,'--page-all','--format','json'];
      if (sinceMs !== undefined) args.push('--start', String(Math.floor(sinceMs / 1000)));
      if (cursor) args.push('--page-token', cursor);
      const result = unpack<MeetingEvents>(await cli(args, signal));
      signal?.throwIfAborted();
      if (id !== current || busy || (result.meeting?.id && result.meeting.id !== current)) throw new Error('Meeting mismatch');
      if (result.has_more || !Array.isArray(result.events)) throw new Error('Meeting event fetch was incomplete');
      if (result.page_token && typeof result.page_token === 'string') cursor = result.page_token;
      return {...result, meeting:{...joined, ...result.meeting, id:current}};
    },
    async leave(): Promise<void> {
      if (!id || busy) return;
      busy = true;
      try {
        const text = await cli(['vc','+meeting-leave','--as','bot','--meeting-id',id,'--format','json']);
        unpack(text);
        if (JSON.parse(text).ok !== true) throw new Error('Unconfirmed leave');
        id = undefined;
        joined = undefined;
        cursor = undefined;
      } finally { busy = false; }
    },
    get meetingId() { return id; },
  };
}

export const bundledCli: Cli = async (args, signal) => {
  const command = process.env.FRIDAY_LARK_CLI ?? join(homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', '@larksuite', 'cli', 'bin', process.platform === 'win32' ? 'lark-cli.exe' : 'lark-cli');
  if (!isAbsolute(command)) throw new Error('Set FRIDAY_LARK_CLI to an absolute path');
  try {
    const {stdout} = await exec(command, args, {signal, encoding:'utf8', timeout:30_000, maxBuffer:8*1024*1024, windowsHide:true});
    return stdout;
  } catch (error) {
    signal?.throwIfAborted();
    const detail = error as {code?:string; stderr?:string; stdout?:string; killed?:boolean};
    if (detail.code === 'ENOENT') throw new PlatformError(-1, 'Feishu CLI not found; set FRIDAY_LARK_CLI to the installed bundled CLI path');
    if (detail.killed && args[1] === '+meeting-events') throw new PlatformError(-2, '读取会议事件超时');
    throw failure(`${detail.stderr ?? ''}\n${detail.stdout ?? ''}`);
  }
};
