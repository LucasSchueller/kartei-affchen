/** JSON with sorted keys, without undefined values. */
export function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x as Record<string, unknown>)
            .filter(([, y]) => y !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : x,
  );
}

/** Timestamps never count as a content change. */
export function sameContent(a: object, b: object): boolean {
  const strip = (x: object): object => {
    const { createdAt, updatedAt, deletedAt, ...rest } = x as Record<string, unknown>;
    void createdAt;
    void updatedAt;
    void deletedAt;
    return rest;
  };
  return stable(strip(a)) === stable(strip(b));
}
