import {BadRequestException, Body, Controller,Get,Inject,Param, ParseIntPipe,Patch,Post,Query,} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBadRequestResponse,ApiBearerAuth, ApiConflictResponse,ApiCreatedResponse,ApiForbiddenResponse,ApiNotFoundResponse,ApiOkResponse,ApiOperation, ApiParam, ApiTags, ApiUnauthorizedResponse,} from '@nestjs/swagger';
import { WORKFORCE_SERVICE } from '../constants';
import {Roles, Role,} from '../auth/decorators/roles.decorator';
import { CreateWorkOrderDto } from './dto/create-work-order.dto';
import { UpdateWorkOrderDto } from './dto/update-work-order.dto';
import { ChangeWorkOrderStatusDto } from './dto/change-work-order-status.dto';
import { ListWorkOrdersQueryDto } from './dto/list-work-orders-query.dto';
import { MapWorkOrdersQueryDto, NearbyWorkOrdersQueryDto } from './dto/spatial-work-orders-query.dto';

@ApiTags('work-orders')
@ApiBearerAuth('access-token')
@Controller('work-orders')
export class WorkOrdersController {
  constructor(
    @Inject(WORKFORCE_SERVICE)
    private readonly client: ClientProxy,
  ) {}

  // ==========================================
  // 1. İŞ EMRİ OLUŞTURMA
  // ==========================================

  @Roles(Role.ADMIN, Role.PLANNER)
  @Post()
  @ApiOperation({summary: 'Yeni iş emri oluşturur',description: 'Yetkili roller: ADMIN, PLANNER. Ekip seçilirse iş emri doğrudan atanır.',})
  @ApiCreatedResponse({description: 'İş emri oluşturuldu',})
  @ApiBadRequestResponse({description: 'Geçersiz veri veya geçmiş bitiş tarihi',})
  @ApiNotFoundResponse({ description: 'Ekip bulunamadı',})
  @ApiConflictResponse({ description: 'Ekip pasif veya aktif üyesi yok' })
  @ApiUnauthorizedResponse({ description: 'Token eksik veya geçersiz',})
  @ApiForbiddenResponse({ description: 'Bu işlem için yetkiniz yok',})
  create(@Body() dto: CreateWorkOrderDto) {
    return this.client.send('createWorkOrder', dto);
  }

  // ==========================================
  // İŞ EMRİ LİSTESİ
  // ==========================================

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get()
  @ApiOperation({
    summary: 'İş emirlerini filtreli, sıralı ve sayfalı listeler',
    description:
      'Yetkili roller: ADMIN, PLANNER, VIEWER. ' +
      'status birden fazla verilebilir (?status=OPEN&status=ASSIGNED). ' +
      'priority sıralaması önem sırasına göredir (URGENT > HIGH > MEDIUM > LOW). ' +
      'Varsayılan sıralama: createdAt desc.',
  })
  @ApiOkResponse({ description: 'İş emri listesi; her kayıtta team (id, name) ve isOverdue bulunur' })
  @ApiBadRequestResponse({ description: 'Geçersiz query parametresi (ör. izin verilmeyen sortBy)' })
  @ApiUnauthorizedResponse({ description: 'Token eksik veya geçersiz' })
  @ApiForbiddenResponse({ description: 'Bu işlem için yetkiniz yok' })
  findAll(@Query() query: ListWorkOrdersQueryDto) {
    return this.client.send('findAllWorkOrders', query);
  }

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('map')
  @ApiOperation({ summary: 'Harita alanındaki konumlu iş emirlerini listeler' })
  @ApiBadRequestResponse({ description: 'Geçersiz bbox veya Haritayı yakınlaştırın' })
  findOnMap(@Query() query: MapWorkOrdersQueryDto) {
    const { bbox, ...filters } = query;
    const parts = bbox.split(',');
    const [minLng, minLat, maxLng, maxLat] = parts.map(Number);
    if (
      parts.length !== 4 ||
      parts.some((part) => !part.trim() || !Number.isFinite(Number(part))) ||
      minLng < -180 || maxLng > 180 || minLat < -90 || maxLat > 90 ||
      minLng >= maxLng || minLat >= maxLat
    ) {
      throw new BadRequestException('Geçersiz bbox');
    }
    if (maxLng - minLng > 1 + 1e-12 || maxLat - minLat > 1 + 1e-12) {
      throw new BadRequestException('Haritayı yakınlaştırın');
    }
    return this.client.send('findMapWorkOrders', { ...filters, minLng, minLat, maxLng, maxLat });
  }

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('nearby')
  @ApiOperation({ summary: 'Yakındaki açık iş emirlerini mesafeye göre listeler' })
  findNearby(@Query() query: NearbyWorkOrdersQueryDto) {
    return this.client.send('findNearbyWorkOrders', query);
  }

  // ==========================================
  // 2. İŞ EMRİ DETAYI
  // ==========================================

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get(':id')
  @ApiOperation({summary: 'İş emri detayını getirir', description: 'Yetkili roller: ADMIN, PLANNER, VIEWER',})
  @ApiParam({ name: 'id', type: Number,example: 1,})
  @ApiOkResponse({description: 'İş emri bulundu. location, {lat, lng} veya null döner.',})
  @ApiBadRequestResponse({ description: 'Geçersiz iş emri ID değeri',})
  @ApiNotFoundResponse({description: 'İş emri bulunamadı',})
  @ApiUnauthorizedResponse({ description: 'Token eksik veya geçersiz',})
  @ApiForbiddenResponse({ description: 'Bu işlem için yetkiniz yok',})
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.client.send('findOneWorkOrder', id);
  }

  // ==========================================
  // 3. İŞ EMRİ GÜNCELLEME
  // ==========================================

  @Roles(Role.ADMIN, Role.PLANNER)
  @Patch(':id')
  @ApiOperation({
    summary: 'İş emrinin temel bilgilerini günceller',
    description:
      'Yetkili roller: ADMIN, PLANNER. ' +
      'Yalnızca title, description, priority, dueAt, location ve address güncellenebilir.',
  })
  @ApiParam({ name: 'id',type: Number,example: 1,})
  @ApiOkResponse({ description: 'İş emri güncellendi',})
  @ApiBadRequestResponse({ description: 'Geçersiz veri veya geçmiş bitiş tarihi',})
  @ApiNotFoundResponse({description: 'İş emri bulunamadı',})
  @ApiConflictResponse({ description: 'Kapanmış iş emri güncellenemez veya version güncel değil' })
  @ApiUnauthorizedResponse({ description: 'Token eksik veya geçersiz',})
  @ApiForbiddenResponse({ description: 'Bu işlem için yetkiniz yok',})
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateWorkOrderDto,
  ) {
    return this.client.send('updateWorkOrder', {
      id,
      version: dto.version,
      ...(dto.locationReason !== undefined && { locationReason: dto.locationReason }),
      data: {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && {
          description: dto.description,
        }),
        ...(dto.priority !== undefined && {
          priority: dto.priority,
        }),
        ...(dto.dueAt !== undefined && { dueAt: dto.dueAt }),
        ...(dto.location !== undefined && { location: dto.location }),
        ...(dto.address !== undefined && { address: dto.address }),
      },
    });
  }

@Patch(':id/status')
@Roles(Role.ADMIN, Role.PLANNER)
@ApiOperation({ summary: 'İş emrinin durumunu değiştirir',})
@ApiOkResponse({description: 'İş emrinin durumu başarıyla güncellendi',})
@ApiBadRequestResponse({description: 'Geçersiz durum, ekip ID veya iptal nedeni',})
@ApiConflictResponse({ description: 'İzin verilmeyen durum geçişi veya version güncel değil' })
@ApiForbiddenResponse({description: 'Bu durum geçişi için yetki yok',})
changeStatus(
  @Param('id', ParseIntPipe) id: number,
  @Body() dto: ChangeWorkOrderStatusDto,
) {
  return this.client.send('changeWorkOrderStatus', {
    id,
    version: dto.version,
    status: dto.status,
    teamId: dto.teamId,
    reason: dto.reason,
  });
}

@Get(':id/team-suggestions')
@Roles(Role.ADMIN, Role.PLANNER)
@ApiOperation({
  summary: 'OPEN iş emri için en uygun 3 ekibi önerir',
  description:
    'Yetkili roller: ADMIN, PLANNER. Değerlendirme aralığı şu an → dueAt. ' +
    'Puan: kapasite saati × 2 (URGENT ise × 4), açık iş emri × −5, geciken iş emri × −10. ' +
    'Her öneri ölçüt bazında döküm içerir; kapasitesi 0 olan ekipler excluded listesinde nedeniyle döner.',
})
@ApiParam({ name: 'id', type: Number, example: 1 })
@ApiOkResponse({ description: 'suggestions (en fazla 3, puana göre azalan) ve excluded' })
@ApiBadRequestResponse({ description: 'Geçersiz iş emri ID değeri' })
@ApiNotFoundResponse({ description: 'İş emri bulunamadı' })
@ApiConflictResponse({ description: 'İş emri OPEN durumda değil' })
suggestTeams(@Param('id', ParseIntPipe) id: number) {
  return this.client.send('suggestTeamsForWorkOrder', id);
}

@Get(':id/history')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@ApiOperation({ summary: 'İş emrinin durum geçmişini listeler',})
@ApiOkResponse({description: 'Durum geçmişi eskiden yeniye sıralı döner'})
@ApiNotFoundResponse({description: 'İş emri bulunamadı',})
findHistory(
  @Param('id', ParseIntPipe) id: number,
) {
  return this.client.send('findWorkOrderHistory', id);
}

}
  