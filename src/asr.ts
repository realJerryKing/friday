const endpoint = 'wss://api.deepgram.com/v1/listen?model=nova-3&language=zh-CN' +
  '&encoding=linear16&sample_rate=16000&channels=1&punctuate=true&interim_results=false';
const maxPending = 4 * 16000 * 2; // Four seconds of PCM. Dropping frames would skew timestamps.

export async function openAsr(
  key: string,
  onText: (text: string, startMs: number, endMs: number) => void,
  onFailure: () => void,
  openingSignal?: AbortSignal,
): Promise<{ write(pcm: Uint8Array): void; close(): Promise<void> }> {
  openingSignal?.throwIfAborted();
  if (!key.trim()) throw new Error('请设置 DEEPGRAM_API_KEY');
  let socket: WebSocket;
  try {
    socket = new WebSocket(endpoint, ['token', key.trim()]);
  } catch {
    // A WebSocket constructor error can include the protocol (the API key).
    throw new Error('Deepgram 连接失败');
  }

  const opened = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  let state: 'opening' | 'live' | 'draining' | 'done' = 'opening';
  let timer = setTimeout(() => finish(false), 10000);

  function finish(ok: boolean) {
    if (state === 'done') return;
    const opening = state === 'opening';
    state = 'done';
    clearTimeout(timer);
    closed.resolve();
    socket.close();
    if (opening) opened.reject(new Error('Deepgram 连接失败'));
    else if (!ok) onFailure();
  }

  function send(frame: string | Uint8Array) {
    const size = typeof frame === 'string' ? frame.length : frame.byteLength;
    if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount + size > maxPending) {
      return finish(false);
    }
    try {
      socket.send(frame);
    } catch {
      return finish(false);
    }
    if (state === 'live') armIdle();
  }

  function armIdle() {
    clearTimeout(timer);
    timer = setTimeout(() => send('{"type":"KeepAlive"}'), 3000);
  }

  socket.onopen = () => {
    if (state !== 'opening') return;
    state = 'live';
    armIdle();
    opened.resolve();
  };
  socket.onerror = () => finish(false);
  socket.onclose = event => finish(state === 'draining' && event.code === 1000);
  socket.onmessage = ({ data }) => {
    if (state !== 'live' && state !== 'draining') return;
    if (typeof data !== 'string' || data.length > 256 * 1024) return finish(false);
    try {
      const result = JSON.parse(data);
      if (result.type === 'Error') return finish(false);
      // CloseStream returns final Results, then summary Metadata, then disconnects.
      if (result.type === 'Metadata' && state === 'draining') return finish(true);
      if (result.type !== 'Results' || result.is_final !== true) return;
      const { start, duration } = result;
      const text = result.channel?.alternatives?.[0]?.transcript;
      if (typeof text !== 'string' || !text.trim()) return;
      const endMs = Math.round((start + duration) * 1000);
      if (!Number.isFinite(start) || !Number.isFinite(duration) || start < 0 || duration < 0 ||
          !Number.isSafeInteger(endMs)) return finish(false);
      onText(text.trim(), Math.round(start * 1000), endMs);
    } catch {
      finish(false);
    }
  };

  // Only cancel the handshake. Already streaming sockets must drain their
  // final transcripts when capture stops, including on a manual pause.
  const cancel = () => { if (state==='opening') finish(false); };
  openingSignal?.addEventListener('abort',cancel,{once:true});
  try { await opened.promise; }
  catch (error) {
    openingSignal?.throwIfAborted();
    throw error;
  } finally { openingSignal?.removeEventListener('abort',cancel); }
  return {
    write(pcm) {
      if (state === 'live' && pcm.byteLength) send(pcm);
    },
    close() {
      if (state === 'live') {
        state = 'draining';
        clearTimeout(timer);
        timer = setTimeout(() => finish(false), 5000);
        send('{"type":"CloseStream"}');
      }
      return closed.promise;
    },
  };
}
