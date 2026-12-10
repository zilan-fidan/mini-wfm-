import { TURKEY_PUBLIC_HOLIDAYS, type PublicHoliday } from './holidays';

export const TIMESHEET_HOLIDAY_CALENDAR = Symbol('TIMESHEET_HOLIDAY_CALENDAR');

export type HolidayCalendar = {
  years: readonly number[];
  holidays: readonly PublicHoliday[];
};

export function loadHolidayCalendar(json?: string): HolidayCalendar {
  const byYear = new Map<string, PublicHoliday[]>();
  for (const holiday of TURKEY_PUBLIC_HOLIDAYS) {
    const year = holiday.date.slice(0, 4);
    const holidays = byYear.get(year) ?? [];
    holidays.push(holiday);
    byYear.set(year, holidays);
  }

  if (json !== undefined) {
    const overrides: unknown = JSON.parse(json);
    if (typeof overrides !== 'object' || overrides === null || Array.isArray(overrides)) {
      throw new Error('Takvim, yıllara göre gruplanmış bir JSON nesnesi olmalıdır');
    }

    for (const [year, holidays] of Object.entries(overrides)) {
      if (!/^[1-9]\d{3}$/.test(year) || !Array.isArray(holidays) || holidays.length === 0) {
        throw new Error(`${year} için geçerli bir yıl ve boş olmayan tatil listesi gereklidir`);
      }

      const dates = new Set<string>();
      const entries = holidays.map((holiday: unknown): PublicHoliday => {
        if (typeof holiday !== 'object' || holiday === null) {
          throw new Error(`${year} tatil kayıtları date, name ve halfDay içermelidir`);
        }
        const { date, name, halfDay } = holiday as Partial<PublicHoliday>;
        if (
          typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.slice(0, 4) !== year ||
          typeof name !== 'string' || !name.trim() || typeof halfDay !== 'boolean'
        ) {
          throw new Error(`${year} yılı için geçersiz tatil kaydı`);
        }
        const timestamp = Date.parse(`${date}T00:00:00Z`);
        if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
          throw new Error(`Geçersiz tatil tarihi: ${date}`);
        }
        if (dates.has(date)) throw new Error(`Tatil tarihi birden fazla tanımlanmış: ${date}`);
        dates.add(date);
        return { date, name: name.trim(), halfDay };
      });
      byYear.set(year, entries);
    }
  }

  return {
    years: [...byYear.keys()].map(Number).sort((a, b) => a - b),
    holidays: [...byYear.values()].flat().sort((a, b) => a.date.localeCompare(b.date)),
  };
}
