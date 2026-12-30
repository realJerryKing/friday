// Status polls can skip every intermediate state of a replacement card.
export function currentBrief<T extends {revision:string;expires:number;card?:{feedback?:string}}>(
  meeting:{briefRevision?:string;briefState:string}, snapshot:T|null, now:number,
):T|null {
  if(!meeting.briefRevision || snapshot?.revision!==meeting.briefRevision || !(snapshot.expires>now)) return null;
  const state=meeting.briefState;
  if(snapshot.card) return state===(snapshot.card.feedback??'ready')?snapshot:null;
  return state==='waiting'||state==='read'?snapshot:null;
}
