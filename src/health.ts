import {createHmac, randomBytes} from 'node:crypto';

type Channel = 'remote' | 'mic';
type Fingerprint = {channel:Channel; atMs:number; digest:string};
function counters() { return {active:false,activityCount:0,confirmed:0}; }

export function audioHealth(levelsOnly=false) {
  const stats = {remote:counters(),mic:counters()};
  const key = randomBytes(32);
  const recent:Fingerprint[] = [];
  let mic = false, suspectedDuplicates = 0;

  function observe(event:Record<string,unknown>):void {
    if (event.kind==='state' || event.kind==='end') {
      if (Array.isArray(event.channels) && event.channels.includes('mic')) mic=true;
      // A quick pause/resume can reconnect without emitting a paused state.
      if (event.state==='paused' || event.state==='connecting' || event.kind==='end') {
        recent.length=0;
        stats.remote.active=stats.mic.active=false;
      }
      return;
    }
    if (event.kind==='activity') {
      const {channel,active}=event;
      if ((channel!=='remote' && channel!=='mic') || typeof active!=='boolean') return;
      if (channel==='mic') mic=true;
      const current=stats[channel];
      if (active && !current.active) current.activityCount++;
      current.active=active;
      return;
    }
    if (event.kind!=='upsert' || !event.row || typeof event.row!=='object') return;
    const {speaker,text,atMs}=event.row as Record<string,unknown>;
    const channel=speaker==='本机麦克风'?'mic':speaker==='应用音频'?'remote':undefined;
    if (!channel || typeof atMs!=='number' || !Number.isSafeInteger(atMs) || atMs<0 ||
        typeof text!=='string' || text.length>16384 || !text.trim()) return;
    if (channel==='mic') mic=true;
    stats[channel].confirmed++;

    // Ignore short acknowledgements. Match once, even if ASR finishes out of order.
    const normalized=text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
    if (Array.from(normalized).length<4) return;
    const digest=createHmac('sha256',key).update(normalized).digest('hex');
    const match=recent.findIndex(item=>item.channel!==channel &&
      Math.abs(item.atMs-atMs)<=3000 && item.digest===digest);
    if (match>=0) {
      recent.splice(match,1);
      suspectedDuplicates++;
    } else {
      if (recent.length===64) recent.shift();
      recent.push({channel,atMs,digest});
    }
  }

  function snapshot():Record<string,unknown> {
    const advice:string[]=[];
    if (suspectedDuplicates) advice.push('两路出现相近时间的同文，可能有串音。请试用耳机并核对麦克风输入。');
    const channels={remote:{...stats.remote},...(mic?{mic:{...stats.mic}}:{})};
    for (const [channel,current] of Object.entries(channels)) {
      const label=channel==='mic'?'麦克风':'应用音频';
      if (!current.activityCount) advice.push(label+'尚未检测到明显电平，请检查'+
        (channel==='mic'?'输入设备和静音状态。':'目标进程和播放音量。'));
      else if (!levelsOnly && !current.confirmed) advice.push(label+'有电平但暂无确认文本，请等待断句并检查识别器。');
    }
    if (!advice.length) advice.push(levelsOnly?'已检测到电平，此模式不转写。':'已有电平和确认文本，请抽查转写准确性。');
    return {kind:'health',channels,suspectedDuplicates,advice};
  }
  return {observe,snapshot};
}
