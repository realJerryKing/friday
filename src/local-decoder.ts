import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createRequire} from 'node:module';

const dir=process.argv[2];
const files=readdirSync(dir);
function model(prefix:string) {
  const matches=files.filter(f=>f.startsWith(prefix) && f.endsWith('.onnx'));
  if (matches.length!==1) throw Error('Expected one model per component');
  return join(dir,matches[0]);
}
const {OnlineRecognizer}=createRequire(import.meta.url)('sherpa-onnx-node');
const recognizer=new OnlineRecognizer({
  featConfig:{sampleRate:16000,featureDim:80},
  modelConfig:{tokens:join(dir,'tokens.txt'),provider:'cpu',numThreads:1,
    transducer:{encoder:model('encoder'),decoder:model('decoder'),joiner:model('joiner')}},
  enableEndpoint:1,rule1MinTrailingSilence:2.4,rule3MinUtteranceLength:15,
  rule2MinTrailingSilence:process.env.FRIDAY_ENDPOINT==='fast' ? 0.64 : 0.8,
});
const stream=recognizer.createStream();
let start=0,end=0;
function finalize() {
  const value=recognizer.getResult(stream).text.trim();
  if (value && end>start) process.send!({kind:'text',value,start,end});
  start=end;
}
process.on('message',(frame:Uint8Array|'finish')=>{
  const finish=frame==='finish';
  // Pad the final chunk for right context, without advancing the meeting clock.
  const samples=new Float32Array(finish?12800:320);
  if (!finish) {
    const pcm=new DataView(frame.buffer,frame.byteOffset,frame.byteLength);
    for (let i=0;i<320;i++) samples[i]=pcm.getInt16(i*2,true)/32768;
    end+=20;
  }
  stream.acceptWaveform({sampleRate:16000,samples});
  if (finish) stream.inputFinished();
  while (recognizer.isReady(stream)) {
    recognizer.decode(stream);
    if (!finish && recognizer.isEndpoint(stream)) {
      finalize(); recognizer.reset(stream);
    }
  }
  if (finish) {
    finalize();
    process.send!({kind:'done'},()=>process.disconnect());
  } else process.send!({kind:'ack'});
});
process.send!({kind:'ready'});
