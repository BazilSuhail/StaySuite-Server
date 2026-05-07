// Small helpers shared by services and controllers.

/** Parses a positive integer from a query/route value, falling back when missing or invalid. */
export function toPositiveInt(
  value: unknown,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const n = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
}

/** True only for a 24-char hex string (a Mongo ObjectId). */
export function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
}

/** Escapes user text so it can be used literally inside a RegExp. */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Returns a copy of `source` with only the listed keys that are actually present. */
export function pick<T extends object>(
  source: unknown,
  keys: readonly string[],
): Partial<T> {
  const out: Record<string, unknown> = {};
  if (!source || typeof source !== 'object') return out as Partial<T>;
  for (const key of keys) {
    if (
      Object.prototype.hasOwnProperty.call(source, key) &&
      (source as any)[key] !== undefined
    ) {
      out[key] = (source as any)[key];
    }
  }
  return out as Partial<T>;
}
