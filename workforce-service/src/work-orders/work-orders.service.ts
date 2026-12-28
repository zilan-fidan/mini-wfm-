import { WorkOrderLocationHistory } from './entities/work-order-location-history.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { WorkOrder } from './entities/work-order.entity';
import { DataSource, EntityManager, Repository, SelectQueryBuilder } from 'typeorm';
import { WorkOrderStatusHistory } from './entities/work-order-status-history.entity';
import { WorkOrderStatus } from './enums/work-order-status.enum';
import { RpcException } from '@nestjs/microservices';
import {WORK_ORDER_TRANSITIONS,WORK_ORDER_STATUS_LABELS,} from './constants/work-order-transitions';
import { TeamZone } from '../teams/entities/team-zone.entity';
import { Team } from '../teams/entities/team.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { FindAllWorkOrdersDto } from './dto/find-all-work-orders.dto';
import {CLOSED_WORK_ORDER_STATUSES,IS_OVERDUE_SQL,WORK_ORDER_ALIAS,resolveSortDirection,resolveWorkOrderSortColumn,} from './constants/work-order-list';
import { workOrderNotFound, workOrderVersionConflict } from './constants/work-order-errors';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import {WORK_ORDER_ASSIGNED, WORK_ORDER_LOCATION_CHANGED, WORK_ORDER_MATERIALS_CHANGED, WORK_ORDER_STATUS_CHANGED, WorkOrderEventDraft} from '../events/work-order-events';
import type { MapWorkOrdersQuery, NearbyWorkOrdersQuery, WorkOrderFilters } from './dto/spatial-work-orders.dto';

type WorkOrderMapRow = Pick<WorkOrder, 'id' | 'code' | 'title' | 'status' | 'priority' | 'teamId'> & {
  lat: number;
  lng: number;
  isOverdue: boolean;
};

function mapWorkOrder<T extends WorkOrderMapRow>({ lat, lng, ...item }: T) {
  return { ...item, location: { lat, lng } };
}

async function resolveAssignment(manager: EntityManager, teamId: number | null | undefined) {
  if (teamId == null || !Number.isInteger(teamId) || teamId <= 0) {
    throw new RpcException({ statusCode: 400, message: 'Atama için geçerli bir teamId zorunludur' });
  }

  // Ekip FOR SHARE ile kilitlenir (kilit sırası: work_order → team → workforce_user, bkz. teams/team-integrity.ts).
  // Ekip pasifleştirme, silme ve üye çıkarma FOR UPDATE aldığı için aktiflik ve aktif üye kontrolü
  // bu işlemlerle sırayla çalışır; aynı ekibe paralel atamalar ise birbirini beklemez.
  const team = await manager.getRepository(Team).findOne({
    select: { id: true, name: true, isActive: true },
    where: { id: teamId },
    lock: { mode: 'pessimistic_read' },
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

  private applyFilters(
    qb: SelectQueryBuilder<WorkOrder>,
    { status, priority, teamId, overdue }: WorkOrderFilters,
  ) {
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
  }

  private locatedWorkOrders() {
    return this.workOrderRepository
      .createQueryBuilder(WORK_ORDER_ALIAS)
      .select('wo.id', 'id')
      .addSelect('wo.code', 'code')
      .addSelect('wo.title', 'title')
      .addSelect('wo.status', 'status')
      .addSelect('wo.priority', 'priority')
      .addSelect('wo.teamId', 'teamId')
      .addSelect(IS_OVERDUE_SQL, 'isOverdue')
      .addSelect('ST_Y(wo.location::geometry)', 'lat')
      .addSelect('ST_X(wo.location::geometry)', 'lng')
      .where('wo.location IS NOT NULL');
  }

  async findMapWorkOrders({ minLng, minLat, maxLng, maxLat, ...filters }: MapWorkOrdersQuery) {
    const limit = 2000;
    const qb = this.locatedWorkOrders()
      .leftJoin('wo.team', 'team')
      .addSelect('team.name', 'teamName')
      .andWhere(
        'ST_Intersects(wo.location::geometry, ST_MakeEnvelope(:minLng, :minLat, :maxLng, :maxLat, 4326))',
        { minLng, minLat, maxLng, maxLat },
      )
      // İptal edilmiş iş emirleri haritada gösterilmez
      .andWhere('wo.status <> :cancelled', { cancelled: WorkOrderStatus.CANCELLED });
    this.applyFilters(qb, filters);

    const rows = await qb.orderBy('wo.id', 'ASC').limit(limit + 1).getRawMany<WorkOrderMapRow & { teamName: string | null }>();
    return { items: rows.slice(0, limit).map(mapWorkOrder), truncated: rows.length > limit };
  }

  // Bildirim listesi gibi başka servislerin kayıtlarını iş emri bilgisiyle zenginleştirmek için kısa özet
  async findWorkOrderSummaries(ids: number[]) {
    if (ids.length === 0) return [];
    return this.workOrderRepository
      .createQueryBuilder(WORK_ORDER_ALIAS)
      .leftJoin('wo.team', 'team')
      .select('wo.id', 'id')
      .addSelect('wo.code', 'code')
      .addSelect('wo.title', 'title')
      .addSelect('wo.status', 'status')
      .addSelect('wo.priority', 'priority')
      .addSelect('team.name', 'teamName')
      .addSelect(IS_OVERDUE_SQL, 'isOverdue')
      .where('wo.id IN (:...ids)', { ids })
      .orderBy('wo.id', 'ASC')
      .getRawMany<Pick<WorkOrder, 'id' | 'code' | 'title' | 'status' | 'priority'> & {
        teamName: string | null;
        isOverdue: boolean;
      }>();
  }

  async findNearbyWorkOrders({ lat, lng, radius }: NearbyWorkOrdersQuery) {
    const point = 'ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography';
    const rows = await this.locatedWorkOrders()
      .andWhere('wo.status NOT IN (:...closedStatuses)', { closedStatuses: CLOSED_WORK_ORDER_STATUSES })
      .andWhere(`ST_DWithin(wo.location, ${point}, :radius)`, { lat, lng, radius })
      .addSelect(`ST_Distance(wo.location, ${point})`, 'distanceM')
      .orderBy('"distanceM"', 'ASC')
      .addOrderBy('wo.id', 'ASC')
      .limit(50)
      .getRawMany<WorkOrderMapRow & { distanceM: number }>();

    return rows.map(mapWorkOrder);
  }

  // Filtreli, sıralı, sayfalı liste; her kayıtta ekip ve hesaplanan isOverdue bulunur
  async findAllWorkOrders(query: FindAllWorkOrdersDto) {
    const {
      page = 1,
      limit = 10,
      search,
      hasLocation,
      dueOn,
      completedOn,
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
      .addSelect(IS_OVERDUE_SQL, 'is_overdue')
      // Başlangıç: işe ilk başlanan an; bitiş: kapanış (tamamlandı/iptal) anı. Kapalı durumlar son durumdur.
      .addSelect((sub) => sub
        .select('MIN(started.changedAt)')
        .from(WorkOrderStatusHistory, 'started')
        .where('started.workOrderId = wo.id')
        .andWhere('started.toStatus = :startedStatus', { startedStatus: WorkOrderStatus.IN_PROGRESS }), 'started_at')
      .addSelect((sub) => sub
        .select('MAX(finished.changedAt)')
        .from(WorkOrderStatusHistory, 'finished')
        .where('finished.workOrderId = wo.id')
        .andWhere('finished.toStatus IN (:...finishedStatuses)', { finishedStatuses: CLOSED_WORK_ORDER_STATUSES }), 'finished_at');

    // Kullanıcı değerleri her zaman parametre olarak gider
    if (search) {
      qb.andWhere('(wo.code ILIKE :search OR wo.title ILIKE :search)', {
        search: `%${search}%`,
      });
    }

    this.applyFilters(qb, query);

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

    if (completedOn) {
      const completedHistory = qb.subQuery()
        .select('1')
        .from(WorkOrderStatusHistory, 'history')
        .where('history.workOrderId = wo.id')
        .andWhere('history.toStatus = :completedStatus')
        .andWhere(`history.changedAt >= (CAST(:completedOn AS date)::timestamp AT TIME ZONE 'Europe/Istanbul')
          AND history.changedAt < ((CAST(:completedOn AS date) + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')`);
      qb.andWhere(`EXISTS ${completedHistory.getQuery()}`, {
        completedOn,
        completedStatus: WorkOrderStatus.COMPLETED,
      });
    }

    const total = await qb.getCount();

    // id ikinci sıralama: aynı değerli kayıtlar sayfalar arasında kaymaz.
    // ManyToOne join satır çoğaltmadığı için offset/limit güvenli ve raw[i] ↔ entities[i] eşleşir
    const { entities, raw } = await qb
      .orderBy(sortColumn, direction)
      .addOrderBy('wo.id', direction)
      .offset((page - 1) * limit)
      .limit(limit)
      .getRawAndEntities<{ is_overdue: boolean; started_at: Date | null; finished_at: Date | null }>();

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
      startedAt: raw[index]?.started_at ?? null,
      finishedAt: raw[index]?.finished_at ?? null,
    }));

    return { data, total, page, limit };
  }

  // 2. ID ile iş emri bulma
  async findOneWorkOrder(id: number, ): Promise<WorkOrder | null> {
    return this.workOrderRepository.findOne({ where: { id },});
  }

  async findWorkOrderDetail(id: number) {
    const { entities, raw } = await this.workOrderRepository.createQueryBuilder('wo')
      .addSelect((subquery) => subquery
        .select("json_build_object('teamId', team.id, 'teamName', team.name)")
        .from(TeamZone, 'zone')
        .innerJoin('zone.team', 'team')
        .where('ST_Covers(zone.area::geometry, wo.location::geometry)')
        .orderBy('team.id', 'ASC')
        .limit(1), 'zone')
      .where('wo.id = :id', { id })
      .getRawAndEntities<{ zone: { teamId: number; teamName: string } | null }>();

    return entities.length ? { ...entities[0], zone: raw[0].zone } : null;
  }

    // İş emri güncelleme (optimistic locking)
  async updateWorkOrder(
    id: number,
    expectedVersion: number,
    data: Partial<WorkOrder>,
    locationEdit?: { actorId: number; role: string; reason?: string; locationOnly: boolean },
  ): Promise<WorkOrder> {
    // dueAt ileri bir tarihe alınırsa gecikme işareti sıfırlanır: yeni süre de geçerse tekrar bildirilir.
    // Aynı UPDATE içinde yapılır; ayrı bir sorgu olsaydı arada kontrol işi eski işareti görebilirdi.
    const values: Partial<WorkOrder> =
      data.dueAt !== undefined && new Date(data.dueAt).getTime() > Date.now()
        ? { ...data, overdueNotifiedAt: null }
        : data;

    return this.dataSource.transaction(async (manager) => {
      const previous = locationEdit ? await manager.findOne(WorkOrder, {
        where: { id }, lock: { mode: 'pessimistic_write' },
      }) : null;
      if (locationEdit && !previous) throw workOrderNotFound();
      if (previous && previous.version !== expectedVersion) throw workOrderVersionConflict();
      const closed = previous !== null && CLOSED_WORK_ORDER_STATUSES.includes(previous.status);
      const reason = locationEdit?.reason?.trim();
      if (closed && !(locationEdit?.locationOnly && locationEdit.role === 'ADMIN')) {
        throw new RpcException({ statusCode: 409, message: 'Kapalı iş emrinin konumunu yalnızca yönetici düzeltebilir' });
      }
      const nextLocation = data.location === undefined ? previous?.location : data.location;
      const nextAddress = data.address === undefined ? previous?.address : data.address;
      const changed = previous !== null && (
        nextLocation?.lat !== previous.location?.lat || nextLocation?.lng !== previous.location?.lng ||
        nextAddress !== previous.address
      );
      if (changed && (closed || previous?.status === WorkOrderStatus.IN_PROGRESS) && !reason) {
        throw new RpcException({ statusCode: 400, message: 'Saha konumu değişikliği için gerekçe zorunludur' });
      }
      if (reason && reason.length > 500) {
        throw new RpcException({ statusCode: 400, message: 'Gerekçe en fazla 500 karakter olabilir' });
      }
      if (previous && locationEdit?.locationOnly && !changed) return previous;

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
      const updated = await manager.findOneByOrFail(WorkOrder, { id });
      if (changed && previous && locationEdit) {
        await manager.insert(WorkOrderLocationHistory, {
          workOrderId: id,
          changedById: locationEdit.actorId,
          reason: reason ?? null,
          previousLocation: previous.location,
          newLocation: updated.location,
          previousAddress: previous.address,
          newAddress: updated.address,
        });
        if (!closed && updated.teamId !== null) {
          const members = await manager.find(WorkforceUser, {
            where: { teamId: updated.teamId, isActive: true }, select: { id: true },
          });
          await this.workOrderEvents.enqueue(manager, [{ draft: {
            eventType: WORK_ORDER_LOCATION_CHANGED,
            occurredAt: new Date().toISOString(),
            workOrder: { id, code: updated.code, title: updated.title, version: updated.version },
            memberIds: members.map((member) => member.id),
          } }]);
        }
      }
      return updated;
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

    if (toStatus === WorkOrderStatus.COMPLETED || toStatus === WorkOrderStatus.CANCELLED) {
      drafts.push({ eventType: WORK_ORDER_MATERIALS_CHANGED, occurredAt, workOrder: snapshot, reason: 'CLOSED', status: toStatus });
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
