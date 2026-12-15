const DEFAULTS = Object.freeze({
  tickFraction: 0.6,
  jitter: 0.4,
  burstEvery: 90,
  burstMs: 12,
  burstOffset: 0,
  startupTicks: 1,
  startupMs: 25,
  allocMb: 0,
  seed: 1
});

function readNumber(raw, name, fallback, {min = 0, max = Number.MAX_SAFE_INTEGER, integer = false, warnings} = {}) {
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    warnings?.push(`${name} must be a number, ignoring`);
    return fallback;
  }
  const clamped = Math.min(max, Math.max(min, value));
  if (clamped !== value) warnings?.push(`${name} out of range, using ${clamped}`);
  return integer ? Math.floor(clamped) : clamped;
}

function hashText(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function createLoadProfile(env = process.env, {tickRate = 25, playerId = 'A'} = {}) {
  const warnings = [];
  const rate = Number.isFinite(tickRate) && tickRate > 0 ? tickRate : 25;
  const periodMs = 1000 / rate;
  const fraction = readNumber(env?.LOAD_TICK_FRACTION, 'LOAD_TICK_FRACTION', DEFAULTS.tickFraction,
    {min: 0, max: 10, warnings});
  let tickMs = null;
  const rawTickMs = env?.LOAD_TICK_MS;
  if (rawTickMs !== undefined && rawTickMs !== '') {
    const parsed = readNumber(rawTickMs, 'LOAD_TICK_MS', null, {min: 0, max: 10000, warnings});
    if (parsed !== null) tickMs = parsed;
  }
  const baseMs = tickMs === null ? fraction * periodMs : tickMs;
  const jitter = readNumber(env?.LOAD_JITTER, 'LOAD_JITTER', DEFAULTS.jitter, {min: 0, max: 1, warnings});
  const burstEvery = readNumber(env?.LOAD_BURST_EVERY, 'LOAD_BURST_EVERY', DEFAULTS.burstEvery,
    {min: 0, max: 1e9, integer: true, warnings});
  const burstMs = readNumber(env?.LOAD_BURST_MS, 'LOAD_BURST_MS', DEFAULTS.burstMs, {min: 0, max: 10000, warnings});
  const burstOffset = readNumber(env?.LOAD_BURST_OFFSET, 'LOAD_BURST_OFFSET', DEFAULTS.burstOffset,
    {min: 0, max: 1e9, integer: true, warnings});
  const startupTicks = readNumber(env?.LOAD_STARTUP_TICKS, 'LOAD_STARTUP_TICKS', DEFAULTS.startupTicks,
    {min: 0, max: 1e9, integer: true, warnings});
  const startupMs = readNumber(env?.LOAD_STARTUP_MS, 'LOAD_STARTUP_MS', DEFAULTS.startupMs, {min: 0, max: 60000, warnings});
  const allocMb = readNumber(env?.LOAD_ALLOC_MB, 'LOAD_ALLOC_MB', DEFAULTS.allocMb, {min: 0, max: 16, warnings});
  const seed = readNumber(env?.LOAD_SEED, 'LOAD_SEED', DEFAULTS.seed, {min: 0, max: 0xffffffff, integer: true, warnings});
  const seatHash = hashText(String(playerId));
  const random = makeRng((seed ^ seatHash) >>> 0);
  const phase = seatHash % 97;

  return {
    tickRate: rate,
    periodMs,
    baseMs,
    jitter,
    burstEvery,
    burstMs,
    burstOffset,
    startupTicks,
    startupMs,
    allocBytes: Math.floor(allocMb * 1024 * 1024),
    seed,
    warnings,
    targetMs(tick) {
      let target = baseMs;
      if (jitter > 0) target *= 1 + jitter * (2 * random() - 1);
      if (burstEvery > 0 && tick >= burstOffset && (tick - burstOffset) % burstEvery === 0) target += burstMs;
      if (tick < startupTicks) target += startupMs;
      return Math.max(0, target);
    },
    actionFor(tick) {
      const shifted = tick + phase;
      return {
        throttle: shifted % 32 < 16 ? 1 : -1,
        turn: shifted % 24 < 12 ? 1 : -1,
        fire: tick % 7 === 0
      };
    }
  };
}
