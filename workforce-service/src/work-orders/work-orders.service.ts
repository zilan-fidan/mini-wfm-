import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { WorkOrder } from './entities/work-order.entity';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { WorkOrderStatusHistory } from './entities/work-order-status-history.entity';
import { WorkOrderStatus } from './enums/work-order-status.enum';
import { RpcException } from '@nestjs/microservices';
import {WORK_ORDER_TRANSITIONS,WORK_ORDER_STATUS_LABELS,} from './constants/work-order-transitions';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { FindAllWorkOrdersDto } from './dto/find-all-work-orders.dto';
import {IS_OVERDUE_SQL,WORK_ORDER_ALIAS,resolveSortDirection,resolveWorkOrderSortColumn,} from './constants/work-order-list';
import { workOrderNotFound, workOrderVersionConflict } from './constants/work-order-errors';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import {WORK_ORDER_ASSIGNED, WORK_ORDER_STATUS_CHANGED, WorkOrderEventDraft} from '../events/work-order-events';



async function resolveAssignment(manager: EntityManager, teamId: number | null | undefined) {
  if (teamId == null || !Number.isInteger(teamId) || teamId <= 0) {
    throw new RpcException({ statusCode: 400, message: 'Atama için geçerli bir teamId zorunludur' });
  }

  const team = await manager.getRepository(Team).findOne({
    select: { id: true, name: true, isActive: true },
    where: { id: teamId },
  });
  if (!team) {
    throw new RpcException({ statusCode: 404, message: 'Ekip bulunamadı' });
  }
  if (!team.isActive) {
    throw new RpcException({ statusCode: 409, message: 'Pasif ekibe iş emri atanamaz' });
  }

  const activeMembers = await manager.getRepository(WorkforceUser).find({
    select: { id: true, firstname: true, lastname: true },
    where: { teamId, isActive: true },
    order: { id: 'ASC' },
  });
  if (activeMembers.length === 0) {
    throw new RpcException({ statusCode: 409, message: 'Aktif üyesi olmayan ekibe iş emri atanamaz' });
  }

  return {
    team: { id: team.id, name: team.name },
    members: activeMembers.map(({ id, firstname, lastname }) => ({ id, firstname, lastname })),
  };
}

function assignmentEvent(
  workOrder: WorkOrder,
  assignment: Awaited<ReturnType<typeof resolveAssignment>>,
  assignedById: number,
  occurredAt: string,
): WorkOrderEventDraft {
  return {
    eventType: WORK_ORDER_ASSIGNED,
    occurredAt,
    workOrder: {
      id: workOrder.id,
      code: workOrder.code,
      title: workOrder.title,
      version: workOrder.version,
      priority: workOrder.priority,
      dueAt: new Date(workOrder.dueAt).toISOString(),
    },
    ...assignment,
    assignedById,
  };
}

@Injectable()
export class WorkOrdersService {
  constructor(
    @InjectRepository(WorkOrder)
    private readonly workOrderRepository: Repository<WorkOrder>,
    private readonly dataSource: DataSource,
    private readonly workOrderEvents: WorkOrderOutbox,
  ) {}

  async createWorkOrder(data: Partial<WorkOrder>): Promise<WorkOrder> {
    return this.dataSource.transaction(async (manager) => {
      const assignment = data.teamId == null ? undefined : await resolveAssignment(manager, data.teamId);
      const workOrder = manager.create(WorkOrder, {
        ...data,
        teamId: assignment?.team.id ?? null,
        status: assignment ? WorkOrderStatus.ASSIGNED : WorkOrderStatus.OPEN,
        version: 1,
      });
      const saved = await manager.save(WorkOrder, workOrder);
      await manager.save(WorkOrderStatusHistory, manager.create(WorkOrderStatusHistory, {
        workOrderId: saved.id,
        fromStatus: null,
        toStatus: saved.status,
        teamId: saved.teamId,
        reason: null,
        changedById: saved.createdById,
      }));

      if (assignment) {
        await this.workOrderEvents.enqueue(manager, [{
          draft: assignmentEvent(saved, assignment, saved.createdById, saved.createdAt.toISOString()),
        }]);
      }

      return manager.findOneByOrFail(WorkOrder, { id: saved.id });
    });
  }

  // Filtreli, sıralı, sayfalı liste; her kayıtta ekip ve hesaplanan isOverdue bulunur
  async findAllWorkOrders(query: FindAllWorkOrdersDto) {
    const {
      page = 1,
      limit = 10,
      search,
      status,
      priority,
      teamId,
      overdue,
      hasLocation,
      dueOn,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = query;

    // Beyaz liste dışındaki değerler 400; SQL'e yalnızca sabit ifadeler gider
    const sortColumn = resolveWorkOrderSortColumn(sortBy);
    const direction = resolveSortDirection(sortOrder);

    const qb = this.workOrderRepository
      .createQueryBuilder(WORK_ORDER_ALIAS)
      .leftJoin(`${WORK_ORDER_ALIAS}.team`, 'team')
      .addSelect(['team.id', 'team.name'])
      .addSelect(IS_OVERDUE_SQL, 'is_overdue');

    // Kullanıcı değerleri her zaman parametre olarak gider
    if (search) {
      qb.andWhere('(wo.code ILIKE :search OR wo.title ILIKE :search)', {
        search: `%${search}%`,
      });
    }

    if (status?.length) {
      qb.andWhere('wo.status IN (:...status)', { status });
    }

    const priorities = Array.isArray(priority) ? priority : priority ? [priority] : [];
    if (priorities.length) {
      qb.andWhere('wo.priority IN (:...priorities)', { priorities });
    }

    const teamIds = Array.isArray(teamId) ? teamId : teamId ? [teamId] : [];
    if (teamIds.length) {
      qb.andWhere('wo.teamId IN (:...teamIds)', { teamIds });
    }

    if (overdue === true) {
      qb.andWhere(IS_OVERDUE_SQL);
    }

    if (hasLocation === true) {
      qb.andWhere('wo.location IS NOT NULL');
    }

    if (dueOn) {
      qb.andWhere(
        `wo.dueAt >= (CAST(:dueOn AS date)::timestamp AT TIME ZONE 'Europe/Istanbul')
         AND wo.dueAt < ((CAST(:dueOn AS date) + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')`,
        { dueOn },
      );
    }

    const total = await qb.getCount();

    // id ikinci sıralama: aynı değerli kayıtlar sayfalar arasında kaymaz.
    // ManyToOne join satır çoğaltmadığı için offset/limit güvenli ve raw[i] ↔ entities[i] eşleşir
    const { entities, raw } = await qb
      .orderBy(sortColumn, direction)
      .addOrderBy('wo.id', direction)
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawAndEntities<{ is_overdue: boolean }>();

    const data = entities.map((workOrder, index) => ({
      id: workOrder.id,
      code: workOrder.code,
      title: workOrder.title,
      description: workOrder.description,
      location: workOrder.location,
      address: workOrder.address,
      status: workOrder.status,
      priority: workOrder.priority,
      dueAt: workOrder.dueAt,
      createdAt: workOrder.createdAt,
      updatedAt: workOrder.updatedAt,
      version: workOrder.version,
      team: workOrder.team
        ? { id: workOrder.team.id, name: workOrder.team.name }
        : null,
      isOverdue: raw[index]?.is_overdue === true,
    }));

    return { data, total, page, limit };
  }

  // 2. ID ile iş emri bulma
  async findOneWorkOrder(id: number, ): Promise<WorkOrder | null> {
    return this.workOrderRepository.findOne({ where: { id },});
  }

    // İş emri güncelleme (optimistic locking)
  async updateWorkOrder(
    id: number,
    expectedVersion: number,
    data: Partial<WorkOrder>,
  ): Promise<WorkOrder> {
    // dueAt ileri bir tarihe alınırsa gecikme işareti sıfırlanır: yeni süre de geçerse tekrar bildirilir.
    // Aynı UPDATE içinde yapılır; ayrı bir sorgu olsaydı arada kontrol işi eski işareti görebilirdi.
    const values: Partial<WorkOrder> =
      data.dueAt !== undefined && new Date(data.dueAt).getTime() > Date.now()
        ? { ...data, overdueNotifiedAt: null }
        : data;

    return this.dataSource.transaction(async (manager) => {
      // Kontrol ve yazma tek sorguda: sürüm eşleşmezse hiçbir satır değişmez.
      // version = version + 1 ifadesini @VersionColumn sayesinde TypeORM ekler.
      const result = await manager
        .createQueryBuilder()
        .update(WorkOrder)
        .set(values)
        .where('id = :id', { id })
        .andWhere('version = :expectedVersion', { expectedVersion })
        .execute();

      if (!result.affected) {
        const exists = await manager.exists(WorkOrder, { where: { id } });
        throw exists ? workOrderVersionConflict() : workOrderNotFound();
      }

      // Satır kilidi hâlâ bizde: okunan sürüm tam olarak bizim yazdığımız sürüm
      return manager.findOneByOrFail(WorkOrder, { id });
    });
  }



 async hasOpenWorkOrdersForTeam(teamId: number,): Promise<boolean> {
  return this.workOrderRepository.exists({
    where: {
      teamId,
      status: In([
        WorkOrderStatus.OPEN,
        WorkOrderStatus.ASSIGNED,
        WorkOrderStatus.IN_PROGRESS,
      ]),
    },
  });
  
}

 
async changeWorkOrderStatus(
  workOrderId: number,
  toStatus: WorkOrderStatus,
  teamId: number | null | undefined,
  reason: string | null | undefined,
  changedById: number,
  actorRole: string,
  expectedVersion: number,

): Promise<WorkOrder> {
  return this.dataSource.transaction(async (manager) => {
    // 1. İş emrini kilitleyerek getir
    const workOrder = await manager
      .getRepository(WorkOrder)
      .createQueryBuilder('wo')
      .setLock('pessimistic_write')
      .where('wo.id = :id', { id: workOrderId })
      .getOne();

    if (!workOrder) {
      throw new RpcException({
        statusCode: 404,
        message: 'İş emri bulunamadı',
      });
    }
    // Kullanıcı eski bir sürüm üzerinden işlem yapıyorsa geçiş kurallarına hiç bakma.
    // Satır FOR UPDATE ile kilitli olduğu için bu okuma güvenli.
    if (workOrder.version !== expectedVersion) {
      throw workOrderVersionConflict();
    }

    const fromStatus = workOrder.status;

    // 2. B19: Geçiş tablosunu kontrol et
    const allowed = WORK_ORDER_TRANSITIONS[fromStatus];

    if (!allowed.includes(toStatus)) {
      throw new RpcException({
        statusCode: 409,
        message:
          `İş emri ${WORK_ORDER_STATUS_LABELS[fromStatus]} ` +
          `durumundan ${WORK_ORDER_STATUS_LABELS[toStatus]} ` +
          `durumuna alınamaz`,
      });
    }

    // 3. Reason kontrolü
    if (
      reason != null &&
      (typeof reason !== 'string' || reason.length > 500)
    ) {
      throw new RpcException({
        statusCode: 400,
        message: 'Reason en fazla 500 karakter olabilir',
      });
    }

    const normalizedReason = reason?.trim() || null;

    // 4. CANCELLED için reason zorunlu
    if (
      toStatus === WorkOrderStatus.CANCELLED &&
      !normalizedReason
    ) {
      throw new RpcException({
        statusCode: 400,
        message: 'İptal nedeni zorunludur',
      });
    }

    // 5. IN_PROGRESS -> CANCELLED yalnızca ADMIN
    if (
      fromStatus === WorkOrderStatus.IN_PROGRESS &&
      toStatus === WorkOrderStatus.CANCELLED &&
      actorRole !== 'ADMIN'
    ) {
      throw new RpcException({
        statusCode: 403,
        message: 'Bu iş emrini yalnızca ADMIN iptal edebilir',
      });
    }

    // 6. OPEN -> ASSIGNED
    const assignment = fromStatus === WorkOrderStatus.OPEN && toStatus === WorkOrderStatus.ASSIGNED
      ? await resolveAssignment(manager, teamId)
      : undefined;
    if (assignment) workOrder.teamId = assignment.team.id;

    // 7. ASSIGNED -> OPEN: atamayı geri al
    if (
      fromStatus === WorkOrderStatus.ASSIGNED &&
      toStatus === WorkOrderStatus.OPEN
    ) {
      workOrder.teamId = null;
    }

    // 8. İş emrinin durumunu değiştir
    workOrder.status = toStatus;

       // save() WHERE id = ... yazar ve sürüme bakmaz; görevin istediği gibi kontrol WHERE içinde
    const result = await manager
      .createQueryBuilder()
      .update(WorkOrder)
      .set({ status: toStatus, teamId: workOrder.teamId })
      .where('id = :id', { id: workOrderId })
      .andWhere('version = :expectedVersion', { expectedVersion })
      .execute();

    if (!result.affected) {
      throw workOrderVersionConflict();
    }

    // 9. Aynı transaction içinde geçmiş kaydı oluştur
    const history = manager.create(WorkOrderStatusHistory, {
      workOrderId: workOrder.id,
      fromStatus,
      toStatus,
      teamId: workOrder.teamId,
      reason: normalizedReason,
      changedById,
    });

    await manager.save(WorkOrderStatusHistory, history);

        // Bellekteki nesnede hâlâ eski sürüm var; yanıt güncel version değerini içermeli
    const updated = await manager.findOneByOrFail(WorkOrder, { id: workOrderId });

    // 10. Olayları hazırla (henüz yayınlama)
    const occurredAt = new Date().toISOString();
    const snapshot = {
      id: updated.id,
      code: updated.code,
      title: updated.title,
      version: updated.version,
    };

    const drafts: WorkOrderEventDraft[] = [
      {
        eventType: WORK_ORDER_STATUS_CHANGED,
        occurredAt,
        workOrder: snapshot,
        fromStatus,
        toStatus,
        teamId: workOrder.teamId,
        reason: normalizedReason,
        changedById,
      },
    ];

    if (assignment) {
      drafts.push(assignmentEvent(updated, assignment, changedById, occurredAt));
    }

    await this.workOrderEvents.enqueue(manager, drafts.map((draft) => ({ draft })));
    return updated;
  });
}

async findWorkOrderHistory(workOrderId: number) {
  return this.dataSource
    .getRepository(WorkOrderStatusHistory)
    .createQueryBuilder('history')
    .innerJoin('history.changedBy', 'account')
    .select([
      'history.id AS id',
      'history.workOrderId AS "workOrderId"',
      'history.fromStatus AS "fromStatus"',
      'history.toStatus AS "toStatus"',
      'history.teamId AS "teamId"',
      'history.reason AS reason',
      'history.changedById AS "changedById"',
      'account.username AS "changedByUsername"',
      'history.changedAt AS "changedAt"',
    ])
    .where('history.workOrderId = :workOrderId', {
      workOrderId,
    })
    .orderBy('history.changedAt', 'ASC')
    .addOrderBy('history.id', 'ASC')
    .getRawMany();
}


}
