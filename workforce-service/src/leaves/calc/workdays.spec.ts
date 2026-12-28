import { TURKEY_PUBLIC_HOLIDAYS } from '../../shifts/calc/holidays';
import { countWorkdays } from './workdays';

describe('countWorkdays', () => {
  it.each([
    ['2026-10-26', '2026-10-30', 3.5],
    ['2026-10-30', '2026-11-02', 2],
    ['2026-10-31', '2026-11-01', 0],
    ['2026-12-15', '2026-12-15', 1],
  ])('%s – %s = %s iş günü', (start, end, expected) => {
    expect(countWorkdays(start, end, TURKEY_PUBLIC_HOLIDAYS)).toBe(expected);
  });
});
