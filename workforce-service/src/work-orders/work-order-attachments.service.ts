import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { WorkOrderAttachment } from './entities/work-order-attachment.entity';
import { WorkOrder } from './entities/work-order.entity';

type NewAttachment = Pick<WorkOrderAttachment,
  'workOrderId' | 'uploadedById' | 'originalName' | 'storedName' | 'mimeType' | 'sizeBytes'>;

@Injectable()
export class WorkOrderAttachmentsService {
  constructor(private readonly dataSource: DataSource) {}

  transaction<T>(run: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction('READ COMMITTED', run);
  }

  workOrderExists(workOrderId: number) {
    return this.dataSource.manager.existsBy(WorkOrder, { id: workOrderId });
  }

  lockWorkOrder(manager: EntityManager, workOrderId: number) {
    return manager.findOne(WorkOrder, {
      where: { id: workOrderId },
      select: { id: true },
      lock: { mode: 'pessimistic_write' },
    });
  }

  list(workOrderId: number) {
    return this.dataSource.manager.find(WorkOrderAttachment, {
      where: { workOrderId },
      order: { id: 'ASC' },
    });
  }

  count(manager: EntityManager, workOrderId: number) {
    return manager.countBy(WorkOrderAttachment, { workOrderId });
  }

  insert(manager: EntityManager, values: NewAttachment) {
    return manager.save(manager.create(WorkOrderAttachment, values));
  }

  find(workOrderId: number, attachmentId: number) {
    return this.dataSource.manager.findOneBy(WorkOrderAttachment, { workOrderId, id: attachmentId });
  }

  findForUpdate(manager: EntityManager, workOrderId: number, attachmentId: number) {
    return manager.findOne(WorkOrderAttachment, {
      where: { workOrderId, id: attachmentId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  remove(manager: EntityManager, workOrderId: number, attachmentId: number) {
    return manager.delete(WorkOrderAttachment, { workOrderId, id: attachmentId });
  }
}
