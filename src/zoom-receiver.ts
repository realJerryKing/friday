import type { EventEmitter } from 'node:events';
import { followReceiver, type ReceiverOptions } from './receiver.ts';

// The host owns authentication, admission and network shutdown on RTMSManager.instance.
export function followZoom(manager:EventEmitter, options:ReceiverOptions & {meetingId:string; streamId:string}) {
  const {meetingId,streamId} = options;
  return followReceiver(manager,{provider:'zoom',meetingId,streamId},options,({send,finish})=>({
    transcript(event) {
      if (event?.streamId!==streamId) return;
      if (event.meetingId!==meetingId || event.productType!=='meeting') return finish('invalid');
      const {type,productType,userId,userName,text,sentenceId,attribute,startTime,endTime,timestamp,language} = event;
      send({type,productType,meetingId,streamId,userId,userName,text,sentenceId,attribute,startTime,endTime,timestamp,language});
    },
    'meeting.rtms_stopped'(e) {
      if (e?.rtms_stream_id===streamId) finish(e.meeting_uuid===meetingId ? 'stopped' : 'interrupted');
    },
    'meeting.rtms_interrupted'(e) {
      if (e?.rtms_stream_id===streamId) finish('interrupted');
    },
    // Terminal socket states alone do not attest to an orderly webhook stop.
    stream_state_changed(e) { if (e?.streamId===streamId && e.state===4) finish('interrupted'); },
    session_state_changed(e) { if (e?.streamId===streamId && e.state===5) finish('interrupted'); },
  }));
}
