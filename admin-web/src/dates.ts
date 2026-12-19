export function formatDate(value: unknown): string {
  let date: Date;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'string') {
    date = new Date(value);
  } else if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof value.toDate === 'function'
  ) {
    date = value.toDate();
  } else {
    return '—';
  }
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}
