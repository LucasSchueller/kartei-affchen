/** Calendar date for lists; times are too precise for "roughly active" values. */
export function formatDate(iso: string, locale = 'de-DE'): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(locale);
}
