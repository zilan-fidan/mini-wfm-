import { Body, Controller, Get, HttpCode, Inject, Module, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../constants';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const types = ['ANNUAL', 'SICK', 'UNPAID', 'OTHER'];
const statuses = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED'];

class CreateLeaveDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  workforceUserId: number;

  @ApiProperty({ enum: types })
  @IsIn(types)
  type: string;

  @ApiProperty({ format: 'date' })
  @Matches(datePattern)
  startDate: string;

  @ApiProperty({ format: 'date' })
  @Matches(datePattern)
  endDate: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

class ListLeavesDto {
  @ApiPropertyOptional({ enum: statuses })
  @IsOptional()
  @IsIn(statuses)
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  workforceUserId?: number;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(datePattern)
  from?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(datePattern)
  to?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page?: number;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

class RejectLeaveDto {
  @ApiProperty({ maxLength: 500 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  note: string;
}

@ApiTags('leaves')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER)
@Controller('leaves')
class LeavesController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Get()
  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  list(@Query() filters: ListLeavesDto) {
    return this.client.send('listLeaves', filters);
  }

  @Get(':id')
  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.client.send('findLeave', id);
  }

  @Post('expire-pending')
  @ApiOperation({ summary: 'Başlangıç günü gelmiş bekleyen izinleri kapatır' })
  @HttpCode(200)
  @Roles(Role.ADMIN)
  expirePendingLeaves() {
    return this.client.send('expirePendingLeaves', {});
  }

  @Post()
  create(@Body() input: CreateLeaveDto) {
    return this.client.send('createLeave', input);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Roles(Role.ADMIN)
  approve(@Param('id', ParseIntPipe) id: number) {
    return this.decide(id, 'approve');
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Roles(Role.ADMIN)
  reject(@Param('id', ParseIntPipe) id: number, @Body() input: RejectLeaveDto) {
    return this.decide(id, 'reject', input.note);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@Param('id', ParseIntPipe) id: number) {
    return this.decide(id, 'cancel');
  }

  private decide(id: number, action: string, note?: string) {
    return this.client.send('decideLeave', { id, action, note });
  }
}

@Module({ controllers: [LeavesController] })
export class LeavesModule {}
