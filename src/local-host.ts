import {companion} from './local-center.ts';
import {listSources} from './sources.ts';
import {launch} from './supervisor.ts';
import {preflight} from '../scripts/preflight.ts';
import {modelDir} from './local-asr.ts';
export {PanelError} from './local-center.ts';

export function localHost(){
  return companion({launch,listSources,preflight:()=>preflight({dir:modelDir})});
}
