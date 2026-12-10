import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { DataSource, EntityManager } from 'typeorm';
import { Account } from '../account/entities/account.entity';
import type { Actor } from '../common/correlation/correlation-context.service';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { WORK_ORDER_COMMENTED } from '../events/work-order-events';
import { workOrderNotFound } from './constants/work-order-errors';
import { WorkOrderComment } from './entities/work-order-comment.entity';
import { WorkOrder } from './entities/work-order.entity';

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const EDIT_WINDOW_MESSAGE = 'Yorumlar yalnızca ilk 15 dakika içinde düzenlenebilir veya silinebilir';

type MutationActor = Pick<Actor, 'id' | 'role'>;

function normalizeBody(value: unknown): string {
  const body = typeof value === 'string' ? value.trim() : '';
  if (!body || Array.from(body).length > 2000 || body.includes('\0')) {
    throw new RpcException({ statusCode: 400, message: 'Yorum 1–2.000 geçerli karakter olmalıdır' });
  }
  return body;
}

function toResponse(comment: WorkOrderComment, authorName: string) {
  const { id, workOrderId, authorId, body, createdAt, updatedAt } = comment;
  return {
    id, workOrderId, authorId, authorName, body, createdAt, updatedAt,
    edited: updatedAt.getTime() > createdAt.getTime(),
  };
}

@Injectable()
export class WorkOrderCommentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: WorkOrderOutbox,
  ) {}

  async list(workOrderId: number, page: number, limit: number) {
    const skip = (page - 1) * limit;
    if (!Number.isSafeInteger(skip) || skip < 0 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RpcException({ statusCode: 400, message: 'Geçersiz sayfalama parametreleri' });
    }
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      if (!(await manager.existsBy(WorkOrder, { id: workOrderId }))) throw workOrderNotFound();
      const [comments, total] = await manager.findAndCount(WorkOrderComment, {
        where: { workOrderId },
        relations: { author: true },
        select: { author: { id: true, username: true } },
        order: { createdAt: 'ASC', id: 'ASC' },
        skip,
        take: limit,
      });
      return { data: comments.map((comment) => toResponse(comment, comment.author.username)), total, page, limit };
    });
  }

  async create(workOrderId: number, value: unknown, actor: Actor) {
    const body = normalizeBody(value);
    return this.dataSource.transaction(async (manager) => {
      const workOrder = await manager.findOne(WorkOrder, {
        where: { id: workOrderId },
        select: { id: true, code: true, title: true, version: true, createdById: true },
        lock: { mode: 'for_key_share' },
      });
      if (!workOrder) throw workOrderNotFound();

      const now = new Date();
      const comment = await manager.save(manager.create(WorkOrderComment, {
        workOrderId, authorId: actor.id, body, createdAt: now, updatedAt: now,
      }));
      const { id, code, title, version, createdById } = workOrder;
      await this.outbox.enqueue(manager, [{
        draft: {
          eventType: WORK_ORDER_COMMENTED,
          workOrder: { id, code, title, version },
          commentId: comment.id,
          authorId: actor.id,
          authorName: actor.username,
          creatorAccountId: createdById,
          occurredAt: comment.createdAt.toISOString(),
        },
      }]);
      return toResponse(comment, actor.username);
    });
  }

  async update(workOrderId: number, commentId: number, value: unknown, actor: MutationActor) {
    const body = normalizeBody(value);
    return this.dataSource.transaction(async (manager) => {
      const comment = await this.lockComment(manager, workOrderId, commentId);
      const now = Date.now();
      this.checkOwnershipAndWindow(comment, actor, now);
      const author = await manager.findOneByOrFail(Account, { id: comment.authorId });
      // Aynı milisaniyede yapılan düzenleme de kayıtta görünür.
      const updatedAt = new Date(Math.max(now, comment.createdAt.getTime() + 1));
      await manager.update(WorkOrderComment, { id: commentId, workOrderId }, { body, updatedAt });
      return toResponse({ ...comment, body, updatedAt }, author.username);
    });
  }

  remove(workOrderId: number, commentId: number, actor: MutationActor) {
    return this.dataSource.transaction(async (manager) => {
      const comment = await this.lockComment(manager, workOrderId, commentId);
      if (actor.role !== 'ADMIN') this.checkOwnershipAndWindow(comment, actor, Date.now());
      await manager.delete(WorkOrderComment, { id: commentId, workOrderId });
      return null;
    });
  }

  private async lockComment(manager: EntityManager, workOrderId: number, commentId: number) {
    const comment = await manager.findOne(WorkOrderComment, {
      where: { id: commentId, workOrderId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!comment) throw new RpcException({ statusCode: 404, message: 'Yorum bulunamadı' });
    return comment;
  }

  private checkOwnershipAndWindow(comment: WorkOrderComment, actor: MutationActor, now: number) {
    if (comment.authorId !== actor.id) {
      throw new RpcException({ statusCode: 403, message: 'Bu yorum için yetkiniz yok' });
    }
    if (now - comment.createdAt.getTime() > EDIT_WINDOW_MS) {
      throw new RpcException({ statusCode: 409, message: EDIT_WINDOW_MESSAGE });
    }
  }
}
