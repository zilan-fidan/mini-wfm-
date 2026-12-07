import { describe, expect, it } from 'vitest';
import { haversineM } from './haversine.ts';
import { moveToward } from './move.ts';
import { advanceWorker } from './simulation.ts';

const start = { lat: 41, lng: 29 };
const finish = { lat: 41.009, lng: 29 };
const stepM = 30_000 / 3600 * 10;

describe('haversineM', () => {
  it.each([
    ['bir derece enlem', start, { lat: 42, lng: 29 }, 111_194.93],
    ['Taksim ve Kadıköy', { lat: 41.037, lng: 28.9857 }, { lat: 40.9923, lng: 29.0233 }, 5_887.02],
    ['aynı konum', start, start, 0],
  ] as const)('%s', (_label, from, to, meters) => {
    expect(haversineM(from, to)).toBeCloseTo(meters, 2);
  });
});

describe('moveToward', () => {
  it.each([
    { steps: 1, expectedLat: 41.000749, arrived: false },
    { steps: 12, expectedLat: 41.008993, arrived: false },
    { steps: 13, expectedLat: 41.009, arrived: true },
  ])('$steps adımda hedefi aşmaz', ({ steps, expectedLat, arrived }) => {
    let result = { position: start, arrived: false };
    for (let index = 0; index < steps; index++) {
      result = moveToward(result.position, finish, stepM);
      expect(result.position.lat).toBeLessThanOrEqual(finish.lat);
    }
    expect(result.position.lat).toBeCloseTo(expectedLat, 6);
    expect(result.position.lng).toBe(finish.lng);
    expect(result.arrived).toBe(arrived);
    if (arrived) expect(result.position).toEqual(finish);
  });

  it.each([
    ['eşit konum', start, start, 0],
    ['mesafeye eşit adım', start, finish, haversineM(start, finish)],
    ['mesafeden uzun adım', start, finish, 2000],
  ] as const)('%s tam hedefe varır', (_label, from, to, step) => {
    expect(moveToward(from, to, step)).toEqual({ position: to, arrived: true });
  });

  it('enlem ile boylamı aynı oranda ilerletir', () => {
    const target = { lat: 41.03, lng: 29.02 };
    const result = moveToward(start, target, haversineM(start, target) / 2);
    expect(result.position.lat).toBeCloseTo(41.015, 10);
    expect(result.position.lng).toBeCloseTo(29.01, 10);
    expect(result.arrived).toBe(false);
  });
});

it('hedefte 30 saniye kalır ve sonra farklı hedefe gider', () => {
  const previous = { id: 1, location: start };
  const next = { id: 2, location: finish };
  const worker = { id: 7, position: start, target: previous, waitUntil: null };
  const targets = [previous, next];
  const arrived = advanceWorker(worker, targets, 0, 10_000);
  expect(arrived.waitUntil).toBe(40_000);
  expect(advanceWorker(arrived, targets, 30_000, 39_999)).toEqual(arrived);
  const departing = advanceWorker(arrived, targets, 30_000, 40_000);
  expect(departing).toMatchObject({ target: next, position: start, waitUntil: null });
  expect(advanceWorker(departing, targets, 40_000, 50_000).position.lat).toBeCloseTo(41.000749, 6);
});
