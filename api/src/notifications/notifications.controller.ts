import { Controller, Get, Inject, Logger, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {ApiBadRequestResponse,ApiBearerAuth,ApiForbiddenResponse, ApiOkResponse,ApiOperation,ApiServiceUnavailableResponse,ApiTags,ApiUnauthorizedResponse,} from '@nestjs/swagger';
import { firstValueFrom } from 'rxjs';
import { NOTIFICATION_SERVICE, WORKFORCE_SERVICE } from '../constants';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';

type WorkforceNotification = { id: number; entityType: string | null; entityId: number | null };
type WorkOrderSummary = { id: number };

// Bildirimler notification-service'ten (TCP) okunur; bağlı iş emrinin özeti workforce-service'ten eklenir
@ApiTags('notifications')
@ApiBearerAuth('access-token')
@Controller('notifications')
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(
    @Inject(NOTIFICATION_SERVICE)
    private readonly client: ClientProxy,
    @Inject(WORKFORCE_SERVICE)
    private readonly workforce: ClientProxy,
  ) {}

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get()
  @ApiOperation({
    summary: 'Personelin bildirimlerini listeler',
    description: 'Yetkili roller: ADMIN, PLANNER, VIEWER. En yeni 100 bildirim, yeniden eskiye. '
      + 'İş emrine bağlı bildirimlerde workOrder alanı (kod, durum, öncelik, ekip) bulunur.',
  })
  @ApiOkResponse({ description: 'Bildirim listesi' })
  @ApiBadRequestResponse({ description: 'workforceUserId eksik veya geçersiz' })
  @ApiUnauthorizedResponse({ description: 'Token eksik veya geçersiz' })
  @ApiForbiddenResponse({ description: 'Bu işlem için yetkiniz yok' })
  @ApiServiceUnavailableResponse({ description: 'notification-service çalışmıyor' })
  async findAll(@Query() query: ListNotificationsQueryDto) {
    const notifications = await firstValueFrom(this.client.send<WorkforceNotification[]>(
      'findNotifications',
      { workforceUserId: query.workforceUserId },
    ));
    const ids = [...new Set(notifications
      .filter((n) => n.entityType === 'WORK_ORDER' && n.entityId !== null)
      .map((n) => n.entityId as number))];

    let summaries: WorkOrderSummary[] = [];
    if (ids.length) {
      try {
        summaries = await firstValueFrom(this.workforce.send<WorkOrderSummary[]>('findWorkOrderSummaries', ids));
      } catch {
        // İş emri bilgisi eklenemese de bildirimler gösterilir; tabloda bu sütunlar boş kalır
        this.logger.warn('Bildirimler için iş emri özetleri alınamadı');
      }
    }

    const byId = new Map(summaries.map((summary) => [summary.id, summary]));
    return notifications.map((n) => ({
      ...n,
      workOrder: n.entityType === 'WORK_ORDER' && n.entityId !== null ? byId.get(n.entityId) ?? null : null,
    }));
  }

  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('work-orders/:workOrderId')
  @ApiOperation({
    summary: 'İş emrinin ürettiği bildirimleri listeler',
    description: 'Yetkili roller: ADMIN, PLANNER, VIEWER. Olay başına tek satır (alıcı sayısıyla), en yeni 100 olay.',
  })
  @ApiOkResponse({ description: 'Bildirim olayları' })
  @ApiBadRequestResponse({ description: 'Geçersiz iş emri ID' })
  @ApiUnauthorizedResponse({ description: 'Token eksik veya geçersiz' })
  @ApiForbiddenResponse({ description: 'Bu işlem için yetkiniz yok' })
  @ApiServiceUnavailableResponse({ description: 'notification-service çalışmıyor' })
  findForWorkOrder(@Param('workOrderId', ParseIntPipe) workOrderId: number) {
    return this.client.send('findWorkOrderNotifications', { workOrderId });
  }
}
