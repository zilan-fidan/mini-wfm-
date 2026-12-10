import assert from 'node:assert/strict';
import test from 'node:test';
import { formatNotificationBadge } from '../src/utils/notification-badge.ts';

for (const [count, expected] of [[0, undefined], [5, '5'], [120, '99+']]) {
  test(`bildirim rozeti, okunmamış sayı ${count}`, () => {
    assert.equal(formatNotificationBadge(count), expected);
  });
}
