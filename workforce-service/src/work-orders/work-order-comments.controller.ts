import { Controller } from '@nestjs/common';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import { WorkOrderCommentsService } from './work-order-comments.service';

type WorkOrderTarget = { workOrderId: number };
type CommentTarget = WorkOrderTarget & { commentId: number };
type CommentBody = { body: unknown };

function validateId(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new RpcException({ statusCode: 400, message: 'Geçersiz iş emri veya yorum kimliği' });
  }
  return id;
}

@Controller()
export class WorkOrderCommentsController {
  constructor(
    private readonly comments: WorkOrderCommentsService,
    private readonly correlationContext: CorrelationContextService,
  ) {}

  @MessagePattern('listWorkOrderComments')
  list(@Payload() { workOrderId, page, limit }: WorkOrderTarget & { page: number; limit: number }) {
    return this.comments.list(validateId(workOrderId), page, limit);
  }

  @MessagePattern('createWorkOrderComment')
  create(@Payload() { workOrderId, body }: WorkOrderTarget & CommentBody) {
    return this.comments.create(validateId(workOrderId), body, this.getMutationActor());
  }

  @MessagePattern('updateWorkOrderComment')
  update(@Payload() { workOrderId, commentId, body }: CommentTarget & CommentBody) {
    return this.comments.update(validateId(workOrderId), validateId(commentId), body, this.getMutationActor());
  }

  @MessagePattern('deleteWorkOrderComment')
  remove(@Payload() { workOrderId, commentId }: CommentTarget) {
    return this.comments.remove(validateId(workOrderId), validateId(commentId), this.getMutationActor());
  }

  private getMutationActor() {
    const actor = this.correlationContext.getActor();
    if (!actor) {
      throw new RpcException({ statusCode: 401, message: 'İşlemi gerçekleştiren hesap doğrulanamadı' });
    }
    if (actor.role !== 'ADMIN' && actor.role !== 'PLANNER') {
      throw new RpcException({ statusCode: 403, message: 'Bu işlem için yetkiniz yok' });
    }
    return actor;
  }
}
