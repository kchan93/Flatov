import { fnv1a32 } from '../rng';
import type { RaidState } from '../types/raid';

/**
 * Deterministically serializes JSON-compatible values with lexicographically sorted object keys.
 * Omits object properties whose value is `undefined`, matching JSON semantics.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  const kind = typeof value;
  if (kind === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (kind === 'number') {
    if (!Number.isFinite(value)) {
      return 'null';
    }
    return Object.is(value, -0) ? '0' : String(value);
  }
  if (kind === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let i = 0; i < value.length; i++) {
      const entry = value[i];
      parts.push(entry === undefined ? 'null' : canonicalStringify(entry));
    }
    return `[${parts.join(',')}]`;
  }
  if (kind === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key === undefined) {
        continue;
      }
      const entry = record[key];
      if (entry === undefined) {
        continue;
      }
      parts.push(`${JSON.stringify(key)}:${canonicalStringify(entry)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return 'null';
}

/**
 * Returns an 8-character lowercase hexadecimal FNV-1a 32-bit hash of the canonical JSON representation.
 */
export function hashState(value: unknown): string {
  return fnv1a32(canonicalStringify(value)).toString(16).padStart(8, '0');
}

/**
 * Computes the canonical state hash for a `RaidState`.
 */
export function hashRaidState(state: RaidState): string {
  return hashState(state);
}
