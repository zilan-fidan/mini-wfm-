import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { of } from 'rxjs';
import { ROLES_KEY, Role } from '../auth/decorators/roles.decorator';
import { CreateVehicleDto, UpdateVehicleDto } from './vehicles.dto';
import { VehiclesController } from './vehicles.module';

describe('Araç API', () => {
  const send = jest.fn((_pattern: string, _data: unknown) => of<unknown>({}));
  const controller = new VehiclesController({ send } as unknown as ClientProxy);
  const pipe = new ValidationPipe({ whitelist: true, transform: true }); // main.ts ile aynı
  const body = (metatype: typeof CreateVehicleDto | typeof UpdateVehicleDto, value: unknown) =>
    pipe.transform(value, { type: 'body', metatype });

  beforeEach(() => send.mockClear());

  it('geçerli araç workforce-service\'e gönderilir; null alanlar kabul edilir', async () => {
    const input = await body(CreateVehicleDto, {
      plate: '06 GBL 363', name: 'Pikap', type: 'PICKUP_4X4', odometerKm: null, teamId: 3,
    });
    controller.create(input as CreateVehicleDto);
    expect(send).toHaveBeenCalledWith('vehicles.create', expect.objectContaining({ plate: '06 GBL 363', teamId: 3 }));
  });

  it.each([
    { plate: '06ABC1', name: 'X', type: 'UFO' },
    { plate: '06ABC1', name: ' ', type: 'VAN' },
    { plate: '06ABC1', name: 'X', type: 'VAN', odometerKm: -1 },
  ])('geçersiz araç 400: %j', async (value) => {
    await expect(body(CreateVehicleDto, value)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('güncelleme kısmi gövde alır', async () => {
    const input = await body(UpdateVehicleDto, { status: 'MAINTENANCE' });
    controller.update(5, input as UpdateVehicleDto);
    expect(send).toHaveBeenCalledWith('vehicles.update', { id: 5, input: { status: 'MAINTENANCE' } });
  });

  it('herkes listeler, yalnızca ADMIN yazar', () => {
    expect(Reflect.getMetadata(ROLES_KEY, VehiclesController)).toEqual([Role.ADMIN, Role.PLANNER, Role.VIEWER]);
    expect(Reflect.getMetadata(ROLES_KEY, VehiclesController.prototype.create)).toEqual([Role.ADMIN]);
    expect(Reflect.getMetadata(ROLES_KEY, VehiclesController.prototype.update)).toEqual([Role.ADMIN]);
  });
});
