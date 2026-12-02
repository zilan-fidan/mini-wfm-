import type { Point, ValueTransformer } from 'typeorm';

export type Coordinates = { lat: number; lng: number };

export const pointTransformer = {
  to(value: Coordinates | null | undefined): Point | null | undefined {
    if (value == null) return value;

    return {
      type: 'Point',
      coordinates: [Number(value.lng.toFixed(6)), Number(value.lat.toFixed(6))],
    };
  },

  from(value: Point | null | undefined): Coordinates | null {
    if (value == null) return null;

    const [lng, lat] = value.coordinates;
    return { lat, lng };
  },
} satisfies ValueTransformer;
