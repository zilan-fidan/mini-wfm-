import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { VehiclesService, type VehicleInput } from './vehicles.service';

@Controller()
export class VehiclesController {
  constructor(private readonly vehicles: VehiclesService) {}

  @MessagePattern('vehicles.list')
  list() {
    return this.vehicles.list();
  }

  @MessagePattern('vehicles.create')
  create(@Payload() input: Partial<VehicleInput>) {
    return this.vehicles.save(input ?? {});
  }

  @MessagePattern('vehicles.update')
  update(@Payload() payload: { id: number; input: Partial<VehicleInput> }) {
    if (!Number.isInteger(payload?.id) || payload.id <= 0 || payload.id > 2147483647) {
      throw new RpcException({ statusCode: 400, message: 'Geçersiz araç ID' });
    }
    return this.vehicles.save(payload.input ?? {}, payload.id);
  }
}
