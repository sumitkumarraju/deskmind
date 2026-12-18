// Base64 for typed arrays via btoa/atob (available in browsers, workers and Node).
const CHUNK = 8192;

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return btoa(bin);
}

function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function encodeInt8(a: Int8Array): string {
  return bytesToB64(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
}

export function decodeInt8(s: string): Int8Array {
  const b = b64ToBytes(s);
  return new Int8Array(b.buffer, b.byteOffset, b.byteLength);
}

export function encodeUint32(a: Uint32Array): string {
  const bytes = new Uint8Array(a.length * 4);
  const dv = new DataView(bytes.buffer);
  for (let i = 0; i < a.length; i++) dv.setUint32(i * 4, a[i], true);
  return bytesToB64(bytes);
}

export function decodeUint32(s: string): Uint32Array {
  const b = b64ToBytes(s);
  if (b.length % 4 !== 0) throw new Error('decodeUint32: length is not a multiple of 4');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = new Uint32Array(b.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = dv.getUint32(i * 4, true);
  return out;
}
