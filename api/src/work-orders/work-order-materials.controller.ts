import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDefined, IsInt, IsNumber, IsPositive, Max, Min, ValidateNested } from 'class-validator';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../constants';
import { InventoryIdPipe } from '../inventory/inventory-id.pipe';

class MaterialLineDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  materialId: number;

  @ApiProperty({ minimum: 0, exclusiveMinimum: true, maximum: 1000000000 })
  @IsNumber()
  @IsPositive()
  @Max(1000000000)
  quantity: number;
}

class ReplaceMaterialsDto {
  @ApiProperty({ type: [MaterialLineDto] })
  @IsArray()
  @IsDefined({ each: true })
  @ValidateNested({ each: true })
  @Type(() => MaterialLineDto)
  materials: MaterialLineDto[];
}

@ApiTags('work-orders')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller('work-orders/:id/materials')
export class WorkOrderMaterialsController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Get()
  list(@Param('id', InventoryIdPipe) workOrderId: number) {
    return this.client.send('workOrderMaterials.list', workOrderId);
  }

  @Put()
  @Roles(Role.ADMIN, Role.PLANNER)
  replace(@Param('id', InventoryIdPipe) workOrderId: number, @Body() input: ReplaceMaterialsDto) {
    return this.client.send('workOrderMaterials.replace', { workOrderId, materials: input.materials });
  }

  @Post('consume')
  @HttpCode(200)
  @Roles(Role.ADMIN, Role.PLANNER)
  consume(@Param('id', InventoryIdPipe) workOrderId: number, @Body() input: MaterialLineDto) {
    return this.client.send('workOrderMaterials.consume', { ...input, workOrderId });
  }
}
