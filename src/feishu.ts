import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';

const exec = promisify(execFile);
export type Cli = (args: string[], signal?: AbortSignal) => Promise<string>;
export type Meeting = { id: string; meeting_no?: string; topic?: string; [key: string]: unknown };
export type MeetingEvents = { meeting: Meeting; identity: unknown; events: unknown[]; has_more: boolean; page_token?: string; warnings?: unknown[] };

export class PlatformError extends Error {
  code: number;
  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

const joinFailures = new Map<number,string>([
  [121001,'飞书内部错误，请勿连续重试'],
  [121002,'飞书拒绝了入会参数，请检查会议号格式'],
  [121003,'检查会议号、会议是否开始、密码、审批及会控设置'],
  [121004,'当前会议状态不支持入会，请确认会议是否已结束'],
  [121005,'会议不存在，请检查会议号是否过期'],
  [121006,'参会人数已达上限'],
  [121007,'机器人正忙，请先确认机器人是否已在会中'],
  [121008,'会议已锁定，请联系主持人'],
  [121009,'需要入会密码，当前原型仅支持无密码测试会议'],
  [121010,'入会密码错误，请停止重试'],
  [121011,'密码尝试已达上限，请停止重试'],
  [121012,'入会请求受限，请停止重试'],
  [121013,'无权加入此会议，请核对邀请和入会范围'],
  [121014,'会议尚未开始，请先由主持人开始会议'],
  [121015,'企业或会议安全策略禁止机器人入会，请联系管理员'],
  [121016,'请主持人开启 AI 总结及允许智能体加入会议'],
  [121017,'调用用户不在会议中，请核对调用身份'],
  [121018,'机器人不在会议中，请检查等候室与参会列表'],
  [121026,'当前会议不支持 AI 总结，机器人无法加入。请换用支持 AI 总结的多人会议'],
  [121027,'当前会议的 AI 总结未开启。请主持人实际开启 AI 总结，仅允许智能体加入会议还不够'],
]);

// Do not print raw CLI errors: they can contain identifiers, argv or meeting text.
type Identity = 'bot' | 'user';
function failure(raw: string, identity: Identity = 'bot') {
  const code = Number(raw.match(/\b(12000[1-4]|1210\d\d|10005|2000[12]|99991672)\b/)?.[1] ?? 0);
  if (identity === 'user') {
    if (/token_missing|need_user_authorization|token_expired/i.test(raw)) return new PlatformError(-4,'请在飞书插件连接本人参会账号并授权获取会议信息');
    if (code === 99991672 || code === 121005 || /missing_scopes|missing required scope/i.test(raw)) return new PlatformError(code || 99991672,'请检查用户身份权限 vc:meeting.meetingevent:read、授权和租户范围');
    if (code === 121009 || code === 120002) return new PlatformError(code,'飞书限制跟会，请主持人确认 AI 总结及允许智能体加入会议均已开启');
    if (code === 121010 || code === 120003) return new PlatformError(code,'用户不在会议中，已停止跟会');
    if (code === 20001 || raw.includes('meeting_status_MEETING_END')) return new PlatformError(20001,'会议已结束');
    if (code) return new PlatformError(code,'用户身份无法读取会议，请检查参会账号、会议状态和访问权限');
  }
  const remedy = joinFailures.get(code);
  if (remedy) return new PlatformError(code,remedy);
  if (code === 20001 || raw.includes('meeting_status_MEETING_END')) return new PlatformError(20001, '会议已结束');
  if (code === 10005 || code === 120004 || /bot is not in (the )?meeting/i.test(raw)) return new PlatformError(120004, '机器人不在会议中，请检查等候室与参会列表');
  if (code === 120002) return new PlatformError(code, '请主持人开启 AI 总结及允许智能体加入会议');
  if (code === 99991672 || /missing_scopes|missing required scope/i.test(raw)) return new PlatformError(99991672, '检查应用权限 vc:meeting.bot.join:write、发布与数据范围');
  if (!code && /\b(ETIMEDOUT|ECONNRESET|EAI_AGAIN|HTTP 50[234]|i\/o timeout)\b/i.test(raw)) {
    return new PlatformError(-2, '读取服务暂时不可用');
  }
  const apiCode = raw.match(/"(?:code|api_code|server_code)"\s*:\s*"?([1-9]\d{3,7})\b/)?.[1];
  return new PlatformError(code || Number(apiCode ?? -3), identity === 'user' ? '用户跟会读取失败，未尝试机器人入会' : '飞书请求未确认，请先核对参会列表，不要重复入会');
}

function unpack<T>(text: string, identity: Identity = 'bot'): T {
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('Feishu CLI returned invalid JSON'); }
  if (!value || typeof value !== 'object' || value.ok === false || value.error || value.code || value.dry_run) throw failure(text,identity);
  if (typeof value.identity === 'string' && value.identity !== identity) throw new Error('Unexpected CLI identity');
  return value.data ?? value;
}

export function meetingNumber(target: string) {
  if (/^\d{9}$/.test(target)) return target;
  const match = /^https:\/\/(?:[a-z0-9-]+\.)*feishu\.cn\/j\/(\d{9})\/?(?:[?#].*)?$/i.exec(target);
  if (!match) throw new Error('Meeting number must be exactly 9 digits or a Feishu /j/ link');
  return match[1];
}

function eventReader(cli: Cli, identity: Identity, meeting: Meeting, sinceMs?: number) {
  let cursor: string | undefined;
  let readerId: string | undefined;
  return async (signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const args = ['vc','+meeting-events','--as',identity,'--meeting-id',meeting.id,'--page-all','--format','json'];
    if (sinceMs !== undefined) args.push('--start', String(Math.floor(sinceMs / 1000)));
    if (cursor) args.push('--page-token', cursor);
    const result = unpack<Omit<MeetingEvents,'events'> & {events:unknown[] | null}>(await cli(args, signal),identity);
    signal?.throwIfAborted();
    const actor = result.identity as {participant_type?:string; id?:string} | undefined;
    if (actor?.participant_type && actor.participant_type !== (identity === 'user' ? 'human' : 'bot')) throw Error('Reader identity mismatch');
    if (readerId && actor?.id && actor.id !== readerId) throw Error('Reader changed');
    if (result.meeting?.id && result.meeting.id !== meeting.id) throw new Error('Meeting mismatch');
    if (result.meeting?.meeting_no && meeting.meeting_no && result.meeting.meeting_no !== meeting.meeting_no) throw new Error('Meeting number mismatch');
    // The CLI's Go slice can marshal to null on a silent poll. Never infer an
    // empty page from a missing key, a partial page or malformed metadata.
    const events = result.events === null && result.has_more === false ? [] : result.events;
    if (result.has_more !== false || !Array.isArray(events)) throw new Error('Meeting event fetch was incomplete');
    if (actor?.id) readerId = actor.id;
    if (result.page_token && typeof result.page_token === 'string') cursor = result.page_token;
    return {...result, events, meeting:{...meeting, ...result.meeting, id:meeting.id}};
  };
}

async function activeMeetings(cli: Cli, signal: AbortSignal) {
  signal.throwIfAborted();
  const raw = await cli(['vc','+meeting-list-active','--as','user','--format','json'],signal);
  signal.throwIfAborted();
  const data = unpack<{meetings?:{meeting_no:string;meeting_id:string}[]}>(raw,'user');
  if (data.meetings === null) return [];
  if (!Array.isArray(data.meetings)) throw Error('Invalid active meeting list');
  return data.meetings;
}

// Discovery is independent of transcript consent. Do not return the list, even
// when multiple rooms are open. No event access or automatic room selection.
export async function checkFollow(cli: Cli, signal: AbortSignal) {
  const meetings = await activeMeetings(cli,signal);
  return {kind:'follow-check', activeMeetings:meetings.length, eventsChecked:false};
}

// No join or leave operation is exposed on the companion path. Never reuse a bot ID.
export async function followMeeting(cli: Cli, target: string, sinceMs: number, signal: AbortSignal) {
  const number = meetingNumber(target);
  const meetings = await activeMeetings(cli,signal);
  const matches = meetings.filter(m => m.meeting_no === number);
  if (matches.length !== 1) throw new PlatformError(-5,'当前账号未找到唯一匹配的活跃会议，请核对会议号和登录账号');
  const id = matches[0].meeting_id;
  if (typeof id !== 'string' || !/^\d{10,32}$/.test(id)) throw Error('Invalid meeting ID');
  return {id, events:eventReader(cli,'user',{id,meeting_no:number},sinceMs)};
}

export function createFeishuMeeting(cli: Cli, sinceMs?: number) {
  let id: string | undefined;
  let read: ReturnType<typeof eventReader> | undefined;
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
        read = eventReader(cli,'bot',meeting,sinceMs);
        return meeting;
      } finally { busy = false; }
    },
    async events(signal?: AbortSignal): Promise<MeetingEvents> {
      if (!read || busy) throw new Error('Not in a meeting');
      const current = read;
      const result = await current(signal);
      if (read !== current || busy) throw new Error('Meeting mismatch');
      return result;
    },
    async leave(): Promise<void> {
      if (!id || busy) return;
      busy = true;
      try {
        const text = await cli(['vc','+meeting-leave','--as','bot','--meeting-id',id,'--format','json']);
        unpack(text);
        if (JSON.parse(text).ok !== true) throw new Error('Unconfirmed leave');
        id = undefined;
        read = undefined;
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
    throw failure(`${detail.stderr ?? ''}\n${detail.stdout ?? ''}`, args[3] === 'user' ? 'user' : 'bot');
  }
};
