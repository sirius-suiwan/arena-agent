// Shared by the match host and deterministic replay readers (including browsers).
export const MATCH_FORMAT = 2;
export const MAX_MATCH_TICKS = Number.MAX_SAFE_INTEGER;

const staticArrays = new WeakMap();

// Opt in only known, deeply immutable data. Use the same canonical encoder
// once instead of re-encoding an unchanged layout on every state hash.
export function cacheCanonicalStaticArray(value) {
  if (!Array.isArray(value) || !Object.isFrozen(value)) throw new TypeError('expected a frozen static array');
  staticArrays.set(value,canonical(value));
}

export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return staticArrays.get(value) ?? ('[' + value.map(canonical).join(',') + ']');
  return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}
