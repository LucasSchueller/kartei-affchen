/**
 * A record without what the app noted for updating it: `packages` of a deck, `package` and `base`
 * in `import` (ADR 0032). They describe one collection and mean nothing in another.
 */
export function withoutMarks<T extends object>(record: T): T {
  const { packages, import: meta, ...rest } = record as T & Record<string, unknown>;
  if (packages === undefined && meta === undefined) return record;
  if (typeof meta !== 'object' || meta === null) return rest as unknown as T;
  const { package: _key, base: _base, ...others } = meta as Record<string, unknown>;
  void _key;
  void _base;
  return (Object.keys(others).length > 0 ? { ...rest, import: others } : rest) as unknown as T;
}
