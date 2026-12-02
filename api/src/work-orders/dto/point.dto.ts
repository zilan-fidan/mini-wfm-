import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, ValidateBy } from 'class-validator';

const TURKEY_BOUNDS = {
  minLat: 35.8,
  maxLat: 42.2,
  minLng: 25.6,
  maxLng: 44.9,
};

export function isInTurkey({ lat, lng }: PointDto): boolean {
  // Türkiye kutusu dünya koordinat aralıklarının tamamen içindedir.
  return lat >= TURKEY_BOUNDS.minLat && lat <= TURKEY_BOUNDS.maxLat &&
    lng >= TURKEY_BOUNDS.minLng && lng <= TURKEY_BOUNDS.maxLng;
}

export function IsInTurkey(): PropertyDecorator {
  return ValidateBy({
    name: 'isInTurkey',
    validator: {
      validate(value: unknown) {
        if (!(value instanceof PointDto)) return true;
        // Biçim hatalarını PointDto üzerindeki sayısal doğrulama bildirir.
        if (typeof value.lat !== 'number' || typeof value.lng !== 'number') return true;
        return isInTurkey(value);
      },
      defaultMessage: () => 'Konum Türkiye sınırları dışında',
    },
  });
}

export class PointDto {
  @ApiProperty({ example: 41.037, minimum: TURKEY_BOUNDS.minLat, maximum: TURKEY_BOUNDS.maxLat })
  @IsNumber()
  lat: number;

  @ApiProperty({ example: 28.9857, minimum: TURKEY_BOUNDS.minLng, maximum: TURKEY_BOUNDS.maxLng })
  @IsNumber()
  lng: number;
}
