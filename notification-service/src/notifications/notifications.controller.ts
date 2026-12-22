import { Controller, HttpStatus, Logger } from '@nestjs/common';
import { Ctx, MessagePattern, Payload, RpcException, TcpContext, Transport } from '@nestjs/microservices';
import { safeCorrelationId } from '../common/correlation/correlation-id';
import { NotificationsService } from './notifications.service';

// Transport.TCP: api'nin okuma istekleri; RabbitMQ kuyruğundan çağrılamaz
@Controller()
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(private readonly notificationsService: NotificationsService) {}

  @MessagePattern('findNotifications', Transport.TCP)
  async findNotifications(
    @Payload() payload: { workforceUserId?: unknown },
    @Ctx() context: TcpContext,
  ) {
    const workforceUserId = payload?.workforceUserId;

    if (!Number.isInteger(workforceUserId) || (workforceUserId as number) <= 0) {
      throw new RpcException({
        statusCode: HttpStatus.BAD_REQUEST,
        message: 'Geçerli bir workforceUserId gönderilmelidir',
      });
    }

    const notifications = await this.notificationsService.findByWorkforceUser(
      workforceUserId as number,
    );

    this.logger.log(
      `findNotifications correlationId=${safeCorrelationId(context.getMetadata?.()?.correlationId)} ` +
        `workforceUserId=${String(workforceUserId)} count=${notifications.length}`,
    );

    return notifications;
  }

  @MessagePattern('findWorkOrderNotifications', Transport.TCP)
  findWorkOrderNotifications(@Payload() payload: { workOrderId: number }) {
    return this.notificationsService.findByWorkOrder(this.positiveInteger(payload?.workOrderId, 'workOrderId'));
  }

  @MessagePattern('findAccountNotifications', Transport.TCP)
  findAccountNotifications(@Payload() payload: { accountId: number; unreadOnly: boolean; page: number }) {
    const accountId = this.positiveInteger(payload?.accountId, 'accountId');
    const page = this.positiveInteger(payload?.page, 'page');
    if (typeof payload.unreadOnly !== 'boolean') {
      throw new RpcException({ statusCode: HttpStatus.BAD_REQUEST, message: 'Geçersiz unreadOnly' });
    }
    return this.notificationsService.findByAccount(accountId, payload.unreadOnly, page);
  }

  @MessagePattern('countUnreadAccountNotifications', Transport.TCP)
  countUnread(@Payload() payload: { accountId: number }) {
    return this.notificationsService.countUnread(this.positiveInteger(payload?.accountId, 'accountId'));
  }

  @MessagePattern('markAccountNotificationRead', Transport.TCP)
  async markRead(@Payload() payload: { accountId: number; id: number }) {
    const accountId = this.positiveInteger(payload?.accountId, 'accountId');
    const id = this.positiveInteger(payload?.id, 'id');
    const result = await this.notificationsService.markRead(accountId, id);
    if (!result) {
      throw new RpcException({ statusCode: HttpStatus.NOT_FOUND, message: 'Bildirim bulunamadı' });
    }
    return result;
  }

  @MessagePattern('markAllAccountNotificationsRead', Transport.TCP)
  markAllRead(@Payload() payload: { accountId: number }) {
    return this.notificationsService.markAllRead(this.positiveInteger(payload?.accountId, 'accountId'));
  }

  private positiveInteger(value: unknown, field: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 2_147_483_647) {
      throw new RpcException({ statusCode: HttpStatus.BAD_REQUEST, message: `Geçersiz ${field}` });
    }
    return value;
  }
}
