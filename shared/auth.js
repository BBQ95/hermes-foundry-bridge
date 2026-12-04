export const authPayload = (role, nonce, worldId, userId, sessionId) => `${role}\n${nonce}\n${worldId}\n${userId}\n${sessionId}`;
const bytes = hex => Uint8Array.from(hex.match(/../g), p => parseInt(p, 16));
const key = (secret, usage) => {
  if (!/^[a-f0-9]{64}$/.test(secret)) throw new Error('INVALID_SECRET');
  return crypto.subtle.importKey('raw', bytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
};
export async function makeProof(secret, payload) {
  const signed = await crypto.subtle.sign('HMAC', await key(secret, 'sign'), new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(signed), b => b.toString(16).padStart(2, '0')).join('');
}
export async function verifyProof(secret, payload, proof) {
  if (typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof)) return false;
  return crypto.subtle.verify('HMAC', await key(secret, 'verify'), bytes(proof), new TextEncoder().encode(payload));
}
