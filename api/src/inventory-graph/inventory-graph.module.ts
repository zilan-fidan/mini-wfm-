import { Controller, Get, Inject, Module, Param, Query, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy, ClientsModule, Transport } from '@nestjs/microservices';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNumber, IsOptional, IsPositive, Max } from 'class-validator';
import { TimeoutError, catchError, throwError, timeout } from 'rxjs';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import type { ApiEnv } from '../config/env.validation';
import { InventoryIdPipe } from '../inventory/inventory-id.pipe';

const GRAPH_SERVICE = 'GRAPH_SERVICE';

class BomQuery {
  @ApiPropertyOptional({ default: 1, maximum: 1000000000 })
  @Type(() => Number)
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @Max(1000000000)
  quantity?: number;
}

@ApiTags('inventory-graph')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller()
class InventoryGraphController {
  constructor(@Inject(GRAPH_SERVICE) private readonly client: ClientProxy) {}

  @Get('materials/:id/bom')
  bom(@Param('id', InventoryIdPipe) id: number, @Query() query: BomQuery) {
    return this.read('inventoryGraph.bom', { id, quantity: query.quantity ?? 1 });
  }

  @Get('materials/:id/impact')
  impact(@Param('id', InventoryIdPipe) id: number) {
    return this.read('inventoryGraph.impact', { id });
  }

  @Get('work-orders/:id/material-sources')
  materialSources(@Param('id', InventoryIdPipe) id: number) {
    return this.read('inventoryGraph.materialSources', { id });
  }

  private read(pattern: string, payload: { id: number; quantity?: number }) {
    return this.client.send(pattern, payload).pipe(
      timeout(8000),
      catchError((error: unknown) => {
        if (error instanceof TimeoutError) {
          return throwError(() => new ServiceUnavailableException('Envanter grafı zamanında yanıt vermedi'));
        }
        return throwError(() => error);
      }),
    );
  }
}

@Module({
  imports: [ClientsModule.registerAsync([{
    name: GRAPH_SERVICE,
    inject: [ConfigService],
    useFactory: (config: ConfigService<ApiEnv, true>) => ({
      transport: Transport.TCP,
      options: {
        host: config.get('GRAPH_SERVICE_HOST', { infer: true }),
        port: config.get('GRAPH_SERVICE_PORT', { infer: true }),
      },
    }),
  }])],
  controllers: [InventoryGraphController],
})
export class InventoryGraphModule {}
