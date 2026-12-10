/** Splits an API date ("2026-03-01") without going through a time zone. */
export function dateParts(date: string): { year: number; month: number; day: number } {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return { year, month, day };
}

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'UTC' });

/** "10 Des 2026", for an API date. */
export function formatDate(date: string): string {
  const { year, month, day } = dateParts(date);
  return dateFormat.format(Date.UTC(year, month - 1, day));
}
