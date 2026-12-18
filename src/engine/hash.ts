// FNV-1a 32-bit over UTF-16 code units, finished with the murmur3 fmix32 avalanche.
// bucket = h & (dim - 1) (dim a power of two); sign = (h >>> 31) ? -1 : 1.
export function hash32(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
