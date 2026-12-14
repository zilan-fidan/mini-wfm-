import type { PublicHoliday } from '../../shifts/calc/holidays';

export const DAY_MS = 86_400_000;

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function countWorkdays(start: string, end: string, holidays: readonly PublicHoliday[]): number {
  const calendar = new Map(holidays.map(({ date, halfDay }) => [date, halfDay ? 0.5 : 0]));
  let total = 0;
  for (let day = Date.parse(start); day <= Date.parse(end); day += DAY_MS) {
    const date = new Date(day);
    if (date.getUTCDay() % 6 !== 0) total += calendar.get(date.toISOString().slice(0, 10)) ?? 1;
  }
  return total;
}
