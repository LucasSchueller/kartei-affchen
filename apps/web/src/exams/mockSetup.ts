/** Number of questions and time limit from the form; a string names the invalid field. */
export function parseSetup(
  count: string,
  limit: string,
): { count: number; limitMinutes: number | null } | 'count' | 'limit' {
  const n = Number(count.trim());
  if (!Number.isInteger(n) || n < 1) return 'count';
  if (limit.trim() === '') return { count: n, limitMinutes: null };
  const minutes = Number(limit.trim());
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) return 'limit';
  return { count: n, limitMinutes: minutes };
}
