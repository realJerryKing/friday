import {companion} from './local-center.ts';
import {archive} from './archive.ts';
import {join,isAbsolute} from 'node:path';
import {listSources} from './sources.ts';
import {launch} from './supervisor.ts';
import {preflight} from '../scripts/preflight.ts';
import {modelDir} from './local-asr.ts';
export {PanelError} from './local-center.ts';

export function localHost(profile?:string){
  const store=profile&&isAbsolute(profile)?archive(join(profile,'data','friday')):undefined;
  return companion({launch,listSources,store,preflight:()=>preflight({dir:modelDir})});
}
