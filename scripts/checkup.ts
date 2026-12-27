import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {preflight} from './preflight.ts';

function run(restart:boolean){
  const child=spawnSync(process.execPath,[fileURLToPath(new URL('./rehearse-local.ts',import.meta.url)),...(restart?['--restart']:[])],
    {timeout:120000,killSignal:'SIGKILL',maxBuffer:16384,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']});
  if(child.status!==0 || child.error) throw Error();
  return JSON.parse(child.stdout);
}

export function checkup(check=preflight,rehearse=run,log=(line:string)=>console.log(line)) {
  const info=check();
  for(const hint of info.hints)log(hint);
  if(!info.offlineRehearsalReady)return 1;
  for(const restart of [false,true]){
    const title=restart?'暂停重启与模拟引用':'双路离线识别';
    log('正在验证：'+title);
    try {
      const r=rehearse(restart);
      if(r.ok!==true || r.channels!==2 || r.rows!==4 || r.epochs!==(restart?2:1) || r.mockCalls!==(restart?1:0)) throw Error();
    } catch {log(title+'未通过，请检查合成样本、模型和本机负载。');return 1;}
    log(title+'通过。');
  }
  log('合成彩排通过。未验证实际设备、会议授权或云服务。');
  return info.platform==='win32' && !info.windowsLocalReady?1:0;
}
if(import.meta.main){
  if(process.argv.length!==2){console.error('Friday 静默彩排不接受参数。');process.exitCode=2;}
  else process.exitCode=checkup();
}
