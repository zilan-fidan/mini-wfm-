import { haversineM, type Position } from './haversine.ts';

export function moveToward(current: Position, target: Position, stepM: number) {
  if (!Number.isFinite(stepM) || stepM < 0) throw new RangeError('Adım sonlu ve negatif olmayan bir sayı olmalı');

  const remainingM = haversineM(current, target);
  if (remainingM <= stepM) return { position: target, arrived: true };

  const fraction = stepM / remainingM;
  return {
    position: {
      lat: current.lat + (target.lat - current.lat) * fraction,
      lng: current.lng + (target.lng - current.lng) * fraction,
    },
    arrived: false,
  };
}
