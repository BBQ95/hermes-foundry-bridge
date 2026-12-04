import { authPayload, verifyProof, makeProof } from '../shared/auth.js';
import { errorCode } from '../shared/errors.js';
import { isRecord } from '../shared/policy.js';

export function createBrowserClient({ url, secret, worldId, userId, execute, onStatus = () => {}, WebSocketImpl = globalThis.WebSocket, allowInsecureLoopback = false }) {
  const endpoint = new URL(url);
  const loopback = allowInsecureLoopback && endpoint.protocol === 'ws:' && endpoint.hostname === '127.0.0.1';
  if ((!loopback && endpoint.protocol !== 'wss:') || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || !endpoint.pathname.endsWith('/bridge') || !/^[a-f0-9]{64}$/.test(secret) || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(worldId) || !/^[A-Za-z0-9]{16}$/.test(userId)) throw new Error('INVALID_CONNECTION_SETTINGS');
  let socket, stopped = false, retry, attempt = 0;
  function connect() {
    if (stopped) return;
    const ws = new WebSocketImpl(endpoint.href);
    socket = ws;
    let state = 'challenge', challenge, messageCount = 0, windowStart = Date.now();
    const deadline = setTimeout(() => { ws.close(1008, 'Handshake timeout'); }, 5000);
    const block = () => { state = 'blocked'; clearTimeout(deadline); onStatus('blocked'); ws.close(1008, 'Authentication or protocol failure'); };
    const send = data => {
      const text = JSON.stringify(data);
      if (new TextEncoder().encode(text).byteLength > 128 * 1024 || ws.bufferedAmount > 128 * 1024) throw new Error('RESPONSE_TOO_LARGE');
      ws.send(text);
    };
    let messageChain = Promise.resolve(), queued = 0;
    const handleMessage = async event => {
      try {
        if (stopped || socket !== ws || typeof event.data !== 'string' || new TextEncoder().encode(event.data).byteLength > 128 * 1024) return block();
        if (Date.now() - windowStart > 10000) { windowStart = Date.now(); messageCount = 0; }
        if (++messageCount > 60) return block();
        const message = JSON.parse(event.data);
        if (!isRecord(message)) return block();
        if (state === 'challenge') {
          if (message.type !== 'challenge' || Object.keys(message).length !== 3 || !/^[a-f0-9]{64}$/.test(message.nonce) || !/^[a-f0-9-]{36}$/.test(message.sessionId)) return block();
          challenge = message;
          state = 'signing';
          const proof = await makeProof(secret, authPayload('client', challenge.nonce, worldId, userId, challenge.sessionId));
          if (state !== 'signing' || stopped || socket !== ws) return;
          state = 'proof';
          send({ type: 'authenticate', worldId, userId, proof });
          return;
        }
        if (state === 'proof') {
          if (message.type !== 'ready' || Object.keys(message).length !== 2) return block();
          state = 'verifying';
          const verified = await verifyProof(secret, authPayload('server', challenge.nonce, worldId, userId, challenge.sessionId), message.proof);
          if (!verified || state !== 'verifying' || stopped || socket !== ws) return block();
          clearTimeout(deadline); state = 'ready'; attempt = 0; onStatus('connected'); return;
        }
        if (state !== 'ready' || message.type !== 'request' || Object.keys(message).length !== 5 || !/^[a-f0-9-]{36}$/.test(message.id) || !isRecord(message.args) || message.args.worldId !== worldId) return block();
        try {
          const result = await execute(message);
          if (!stopped && socket === ws && ws.readyState === 1) send({ type: 'response', id: message.id, ok: true, result });
        } catch (error) {
          if (!stopped && socket === ws && ws.readyState === 1) send({ type: 'response', id: message.id, ok: false, error: errorCode(error) });
        }
      } catch { block(); }
    };
    ws.onmessage = event => {
      if (++queued > 4) { block(); return; }
      messageChain = messageChain.then(() => handleMessage(event)).catch(block).finally(() => { queued--; });
    };
    ws.onerror = () => {};
    ws.onclose = event => {
      clearTimeout(deadline);
      if (stopped || socket !== ws) return;
      if (state === 'blocked' || event.code === 1008 || event.code === 1009 || attempt >= 8) { onStatus('blocked'); return; }
      onStatus('disconnected');
      retry = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempt++));
    };
  }
  return {
    start() { if (socket || stopped) return; connect(); },
    stop() { stopped = true; clearTimeout(retry); socket?.close(1000, 'Client stopped'); },
  };
}
