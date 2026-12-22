import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStatusMovements, formatDuration } from '../src/utils/status-movements.ts';

const item = (id, fromStatus, toStatus, changedAt) => ({
  id, workOrderId: 1, fromStatus, toStatus, teamId: null, reason: null,
  changedById: 1, changedByUsername: 'admin', changedAt,
});

test('her durumun bitişi bir sonraki değişikliktir; sıralama karışık gelse de eskiden yeniye dizilir', () => {
  const rows = buildStatusMovements([
    item(3, 'ASSIGNED', 'IN_PROGRESS', '2026-12-01T10:30:00Z'),
    item(1, null, 'OPEN', '2026-12-01T08:00:00Z'),
    item(2, 'OPEN', 'ASSIGNED', '2026-12-01T09:00:00Z'),
  ], new Date('2026-12-01T12:00:00Z'));

  assert.deepEqual(rows.map(({ id, endAt, ongoing, durationMs }) => ({ id, endAt, ongoing, durationMs })), [
    { id: 1, endAt: '2026-12-01T09:00:00Z', ongoing: false, durationMs: 60 * 60_000 },
    { id: 2, endAt: '2026-12-01T10:30:00Z', ongoing: false, durationMs: 90 * 60_000 },
    { id: 3, endAt: null, ongoing: true, durationMs: 90 * 60_000 },
  ]);
});

test('kapanış durumu son satırdır: bitişi ve süresi yoktur', () => {
  const [, last] = buildStatusMovements([
    item(1, 'IN_PROGRESS', 'COMPLETED', '2026-12-01T09:00:00Z'),
    item(0, null, 'IN_PROGRESS', '2026-12-01T08:00:00Z'),
  ], new Date('2026-12-02T00:00:00Z'));
  assert.deepEqual({ endAt: last.endAt, ongoing: last.ongoing, durationMs: last.durationMs },
    { endAt: null, ongoing: false, durationMs: null });
});

for (const [minutes, expected] of [[0.5, "1 dk'dan az"], [45, '45 dk'], [120, '2 sa'], [135, '2 sa 15 dk'], [1440, '1 gün'], [4560, '3 gün 4 sa']]) {
  test(`süre ${minutes} dk → ${expected}`, () => {
    assert.equal(formatDuration(minutes * 60_000), expected);
  });
}
