import type { LeaveNotificationEvent } from '../common/events/leave-events';
import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, Not, Repository } from 'typeorm';
import type { WorkOrderAssignedEvent, WorkOrderCommentedEvent, WorkOrderLocationChangedEvent, WorkOrderOverdueEvent } from '../common/events/work-order-events';
import { Notification, NotificationType } from './entities/notification.entity';

export const NOTIFICATION_LIST_LIMIT = 100;
const ACCOUNT_PAGE_SIZE = 10;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
// Bildirim metnindeki tarih kullanıcıların saatiyle yazılır (UTC değil)
export const NOTIFICATION_TIME_ZONE = 'Europe/Istanbul';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
  ) {}

  // Ekibin her aktif üyesine atama bildirimi
  createForWorkOrderAssigned(event: WorkOrderAssignedEvent) {
    const { workOrder, team } = event;

    return this.insertNotifications(event.members.map(({ id }) => ({
      eventId: event.eventId,
      workforceUserId: id,
      type: NotificationType.WORK_ORDER_ASSIGNED,
      entityType: 'WORK_ORDER',
      entityId: workOrder.id,
      title: `Ekibinize iş emri atandı: ${workOrder.code}`.slice(0, 200),
      body: `"${workOrder.title}" iş emri ${team.name} ekibine atandı.`,
    })));
  }

  createForWorkOrderLocationChanged({ eventId, workOrder, memberIds }: WorkOrderLocationChangedEvent) {
    return this.insertNotifications(memberIds.map((workforceUserId) => ({
      eventId,
      workforceUserId,
      type: NotificationType.WORK_ORDER_LOCATION_CHANGED,
      entityType: 'WORK_ORDER',
      entityId: workOrder.id,
      title: `Saha konumu güncellendi: ${workOrder.code}`.slice(0, 200),
      body: `"${workOrder.title}" iş emrinin güncel saha konumu ve adresi iş emri detayında bulunur.`,
    })));
  }

  createForWorkOrderCommented(event: WorkOrderCommentedEvent) {
    const { workOrder, authorId, authorName, creatorAccountId } = event;
    if (authorId === creatorAccountId) return this.insertNotifications([]);

    return this.insertNotifications([{
      eventId: event.eventId,
      accountId: creatorAccountId,
      type: NotificationType.WORK_ORDER_COMMENTED,
      entityType: 'WORK_ORDER',
      entityId: workOrder.id,
      title: `Yeni iş emri yorumu: ${workOrder.code}`.slice(0, 200),
      body: `${authorName}, "${workOrder.title}" iş emrine yorum yazdı.`,
    }]);
  }

  createForWorkOrderOverdue(event: WorkOrderOverdueEvent) {
    const { workOrder } = event;
    const dueAt = new Date(workOrder.dueAt).toLocaleString('tr-TR', {
      timeZone: NOTIFICATION_TIME_ZONE,
      dateStyle: 'short',
      timeStyle: 'short',
    });
    const content = {
      eventId: event.eventId,
      type: NotificationType.WORK_ORDER_OVERDUE,
      entityType: 'WORK_ORDER' as const,
      entityId: workOrder.id,
      body: `"${workOrder.title}" iş emrinin bitiş zamanı (${dueAt}) geçti.`,
    };

    return this.insertNotifications([
      ...event.members.map(({ id }) => ({
        ...content,
        workforceUserId: id,
        title: `İş emri gecikti: ${workOrder.code}`.slice(0, 200),
      })),
      ...[...new Set(event.recipientAccountIds)].map((accountId) => ({
        ...content,
        accountId,
        title: `${workOrder.code} gecikti`.slice(0, 200),
      })),
    ]);
  }

  createForLeave(event: LeaveNotificationEvent) {
    const { type, title } = {
      leaveRequested: { type: NotificationType.LEAVE_REQUESTED, title: 'Yeni izin talebi' },
      leaveDecided: { type: NotificationType.LEAVE_DECIDED, title: 'İzin talebi kararı' },
      leaveExpired: { type: NotificationType.LEAVE_EXPIRED, title: 'İzin talebinin süresi doldu' },
    }[event.eventType];
    return this.insertNotifications([...new Set(event.recipientAccountIds)].map((accountId) => ({
      eventId: event.eventId,
      accountId,
      type,
      title,
      body: event.body,
      entityType: 'LEAVE_REQUEST',
      entityId: event.leaveId,
    })));
  }

  // Tek INSERT ve alıcı başına tekillik kısıtı, eşzamanlı olay teslimlerinde de geçerlidir.
  private async insertNotifications(rows: Partial<Notification>[]): Promise<{ created: number; duplicate: number }> {
    if (rows.length === 0) {
      return { created: 0, duplicate: 0 };
    }

    const result = await this.notificationRepository
      .createQueryBuilder()
      .insert()
      .into(Notification)
      .values(rows)
      .orIgnore()
      .returning(['id'])
      .execute();

    // RETURNING yalnızca gerçekten eklenen satırları döndürür
    const created = Array.isArray(result.raw) ? result.raw.length : 0;
    return { created, duplicate: rows.length - created };
  }

  findByWorkforceUser(workforceUserId: number): Promise<Notification[]> {
    return this.notificationRepository.find({
      where: { workforceUserId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: NOTIFICATION_LIST_LIMIT,
    });
  }

  // Bir olay birden çok alıcıya ayrı kayıt üretir; iş emri geçmişinde olay başına tek satır gösterilir
  async findByWorkOrder(workOrderId: number) {
    const rows = await this.notificationRepository
      .createQueryBuilder('n')
      .select('n.event_id', 'eventId')
      .addSelect('n.type', 'type')
      .addSelect('MIN(n.id)', 'id')
      .addSelect('(ARRAY_AGG(n.title ORDER BY n.id))[1]', 'title')
      .addSelect('(ARRAY_AGG(n.body ORDER BY n.id))[1]', 'body')
      .addSelect('MIN(n.created_at)', 'createdAt')
      .addSelect('COUNT(*)::int', 'recipientCount')
      .where('n.entity_type = :entityType', { entityType: 'WORK_ORDER' })
      .andWhere('n.entity_id = :workOrderId', { workOrderId })
      .groupBy('n.event_id')
      .addGroupBy('n.type')
      .orderBy('"createdAt"', 'DESC')
      .addOrderBy('"id"', 'DESC')
      .limit(NOTIFICATION_LIST_LIMIT)
      .getRawMany<{
        eventId: string;
        type: NotificationType;
        id: number;
        title: string;
        body: string;
        createdAt: Date;
        recipientCount: number;
      }>();
    return rows;
  }

  async findByAccount(accountId: number, unreadOnly: boolean, page: number) {
    const [items, total] = await this.notificationRepository.findAndCount({
      where: { accountId, ...(unreadOnly ? { readAt: IsNull() } : {}) },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * ACCOUNT_PAGE_SIZE,
      take: ACCOUNT_PAGE_SIZE,
    });
    return { items, total, page, pageSize: ACCOUNT_PAGE_SIZE };
  }

  async countUnread(accountId: number) {
    const count = await this.notificationRepository.countBy({ accountId, readAt: IsNull() });
    return { count };
  }

  async markRead(accountId: number, id: number) {
    const readAt = new Date();
    const result = await this.notificationRepository.update(
      { id, accountId, readAt: IsNull() },
      { readAt },
    );
    if (result.affected) return { id, readAt };

    const notification = await this.notificationRepository.findOneBy({ id, accountId });
    return notification ? { id, readAt: notification.readAt } : null;
  }

  async markAllRead(accountId: number) {
    const result = await this.notificationRepository.update(
      { accountId, readAt: IsNull() },
      { readAt: new Date() },
    );
    return { updated: result.affected ?? 0 };
  }

  async purgeOldNotifications(now = new Date()): Promise<number> {
    const result = await this.notificationRepository.delete({
      readAt: Not(IsNull()),
      createdAt: LessThan(new Date(now.getTime() - RETENTION_MS)),
    });
    const deleted = result.affected ?? 0;
    this.logger.log(`purgeOldNotifications deleted=${deleted}`);
    return deleted;
  }
}
