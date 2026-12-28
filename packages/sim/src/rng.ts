/**
 * Pure deterministic PRNG primitives for @flatov/sim.
 * Uses FNV-1a 32-bit hashing, SplitMix32 seeding, and xoshiro128**.
 * Strictly forbidden from using Math.random, Date.now, or performance.now.
 */

export type RngState = readonly [number, number, number, number];

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const FALLBACK_STATE: RngState = [0x9e3779b9, 0x243f6a88, 0xb7e15162, 0x85ebca6b];

function hashByte(hash: number, byte: number): number {
  return Math.imul((hash ^ (byte & 0xff)) >>> 0, FNV_PRIME) >>> 0;
}

/**
 * Deterministic 32-bit FNV-1a hash over the UTF-8 byte sequence of `input`.
 * Always returns an unsigned 32-bit integer (`>>> 0`).
 */
export function fnv1a32(input: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code < 0x80) {
      hash = hashByte(hash, code);
    } else if (code < 0x800) {
      hash = hashByte(hash, 0xc0 | (code >>> 6));
      hash = hashByte(hash, 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        const cp = 0x10000 + (((code - 0xd800) << 10) | (next - 0xdc00));
        hash = hashByte(hash, 0xf0 | (cp >>> 18));
        hash = hashByte(hash, 0x80 | ((cp >>> 12) & 0x3f));
        hash = hashByte(hash, 0x80 | ((cp >>> 6) & 0x3f));
        hash = hashByte(hash, 0x80 | (cp & 0x3f));
        i++;
      } else {
        hash = hashByte(hash, 0xef);
        hash = hashByte(hash, 0xbf);
        hash = hashByte(hash, 0xbd);
      }
    } else {
      hash = hashByte(hash, 0xe0 | (code >>> 12));
      hash = hashByte(hash, 0x80 | ((code >>> 6) & 0x3f));
      hash = hashByte(hash, 0x80 | (code & 0x3f));
    }
  }
  return hash >>> 0;
}

/**
 * Pure 32-bit SplitMix generator producing unsigned 32-bit integers.
 */
export function splitmix32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

/**
 * Creates a non-all-zero xoshiro128** state from a seed string.
 */
export function createRng(seedStr: string): RngState {
  const seed = fnv1a32(seedStr);
  const expand = splitmix32(seed);
  const s0 = expand();
  const s1 = expand();
  const s2 = expand();
  const s3 = expand();
  if ((s0 | s1 | s2 | s3) === 0) {
    return FALLBACK_STATE;
  }
  return [s0, s1, s2, s3];
}

function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

/**
 * Advances a xoshiro128** generator by one step without mutating the input state.
 */
export function nextUint32(rng: RngState): { value: number; next: RngState } {
  let s0 = rng[0] >>> 0;
  let s1 = rng[1] >>> 0;
  let s2 = rng[2] >>> 0;
  let s3 = rng[3] >>> 0;

  if ((s0 | s1 | s2 | s3) === 0) {
    s0 = FALLBACK_STATE[0];
    s1 = FALLBACK_STATE[1];
    s2 = FALLBACK_STATE[2];
    s3 = FALLBACK_STATE[3];
  }

  const value = Math.imul(rotl32(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
  const t = (s1 << 9) >>> 0;

  s2 = (s2 ^ s0) >>> 0;
  s3 = (s3 ^ s1) >>> 0;
  s1 = (s1 ^ s2) >>> 0;
  s0 = (s0 ^ s3) >>> 0;
  s2 = (s2 ^ t) >>> 0;
  s3 = rotl32(s3, 11);

  return { value, next: [s0, s1, s2, s3] };
}

/**
 * Returns a uniformly distributed integer in the inclusive range `[min, max]`
 * using rejection sampling to eliminate modulo bias.
 */
export function nextRange(
  rng: RngState,
  min: number,
  max: number
): { value: number; next: RngState } {
  const minInt = Math.trunc(min);
  const maxInt = Math.trunc(max);
  if (maxInt < minInt) {
    throw new RangeError(`nextRange invalid bounds: min (${minInt}) > max (${maxInt})`);
  }
  const span = maxInt - minInt + 1;
  if (span > 0x100000000) {
    throw new RangeError(`nextRange span exceeds 2^32: ${span}`);
  }
  if (span === 1) {
    return { value: minInt, next: rng };
  }
  const maxUnbiased = Math.floor(0x100000000 / span) * span;
  let cur = rng;
  while (true) {
    const step = nextUint32(cur);
    cur = step.next;
    if (span === 0x100000000 || step.value < maxUnbiased) {
      return { value: minInt + (step.value % span), next: cur };
    }
  }
}

/**
 * Rolls a basis-points check (`chanceBp` clamped to `0..10000`).
 * Always draws `roll` in `0..9999`; `hit` is `roll < clampedChanceBp`.
 */
export function rollBp(
  rng: RngState,
  chanceBp: number
): { hit: boolean; roll: number; next: RngState } {
  const clamped = Math.max(0, Math.min(10000, Math.round(chanceBp)));
  const { value: roll, next } = nextRange(rng, 0, 9999);
  return { hit: roll < clamped, roll, next };
}
