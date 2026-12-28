import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import type { LeaveEventDraft } from '../events/leave-events';
import { WorkOrderOutbox } from '../events/work-order-outbox.service';
import { Shift } from '../shifts/entities/shift.entity';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { LeaveRequest } from './leave-request.entity';
import type { LeaveStatus } from './leave-status';

type LeaveFilters = { status?: LeaveStatus; workforceUserId?: number; from?: string; to?: string; page?: number; limit?: number };
type LeaveRange = Pick<LeaveRequest, 'workforceUserId' | 'startDate' | 'endDate'>;
type NewLeave = Pick<LeaveRequest, 'workforceUserId' | 'type' | 'startDate' | 'endDate' | 'workdays' | 'reason' | 'status' | 'createdById'>;
type ExpiredLeave = { id: number; createdById: number };
type LeaveDecision = Pick<LeaveRequest, 'status' | 'decidedById' | 'decidedAt' | 'decisionNote'>;

@Injectable()
export class LeavesService {
  constructor(
    private readonly db: DataSource,
    private readonly outbox: WorkOrderOutbox,
  ) {}

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.db.transaction(work);
  }

  async list(filters: LeaveFilters) {
    const { status, workforceUserId, from, to, page = 1, limit = 20 } = filters;
    const [items, total] = await this.db.getRepository(LeaveRequest).findAndCount({
      where: {
        status, workforceUserId,
        ...(from ? { endDate: MoreThanOrEqual(from) } : {}),
        ...(to ? { startDate: LessThanOrEqual(to) } : {}),
      },
      order: { startDate: 'DESC', id: 'DESC' }, skip: (page - 1) * limit, take: limit,
    });
    const people = items.length ? await this.db.manager.find(WorkforceUser, {
      select: { id: true, firstname: true, lastname: true },
      where: { id: In([...new Set(items.map(({ workforceUserId }) => workforceUserId))]) },
    }) : [];
    const creators = items.length ? await this.db.manager.find(Account, {
      select: { id: true, username: true },
      where: { id: In([...new Set(items.map(({ createdById }) => createdById))]) },
    }) : [];
    const peopleById = new Map(people.map((person) => [person.id, person]));
    const creatorsById = new Map(creators.map((account) => [account.id, account]));
    return {
      items: items.map((leave) => ({
        ...leave, workforceUser: peopleById.get(leave.workforceUserId), createdBy: creatorsById.get(leave.createdById),
      })),
      total, page, limit,
    };
  }

  async getDetail(id: number) {
    const leave = await this.findOne(id);
    if (!leave) return null;
    const workforceUser = await this.db.manager.findOne(WorkforceUser, {
      select: { id: true, firstname: true, lastname: true },
      where: { id: leave.workforceUserId },
    });
    const createdBy = await this.db.manager.findOne(Account, {
      select: { id: true, username: true },
      where: { id: leave.createdById },
    });
    return { ...leave, workforceUser, createdBy };
  }

  findOne(id: number) {
    return this.db.manager.findOneBy(LeaveRequest, { id });
  }

  lockPerson(manager: EntityManager, id: number) {
    return manager.findOne(WorkforceUser, { where: { id }, lock: { mode: 'pessimistic_write' } });
  }

  hasOverlappingLeave(manager: EntityManager, { workforceUserId, startDate, endDate }: LeaveRange) {
    return manager.existsBy(LeaveRequest, {
      workforceUserId, status: In(['PENDING', 'APPROVED']),
      startDate: LessThanOrEqual(endDate), endDate: MoreThanOrEqual(startDate),
    });
  }

  findOverlappingShift(manager: EntityManager, { workforceUserId, startDate, endDate }: LeaveRange) {
    return manager.getRepository(Shift).createQueryBuilder('shift')
      .where('shift.workforceUserId = :id', { id: workforceUserId })
      .andWhere("shift.startAt < ((CAST(:end AS date) + 1)::timestamp AT TIME ZONE 'Europe/Istanbul')", { end: endDate })
      .andWhere("shift.endAt > (CAST(:start AS date)::timestamp AT TIME ZONE 'Europe/Istanbul')", { start: startDate })
      .orderBy('shift.startAt', 'ASC').addOrderBy('shift.id', 'ASC').getOne();
  }

  insert(manager: EntityManager, input: NewLeave) {
    return manager.save(manager.create(LeaveRequest, input));
  }

  async updateDecision(manager: EntityManager, id: number, expectedStatus: LeaveStatus, decision: LeaveDecision) {
    const result = await manager.update(LeaveRequest, { id, status: expectedStatus }, decision);
    return result.affected === 1 ? manager.findOneByOrFail(LeaveRequest, { id }) : null;
  }

  async updateExpiredLeaves(manager: EntityManager, today: string, expectedStatus: LeaveStatus, status: LeaveStatus, now: Date) {
    const result = await manager.createQueryBuilder()
      .update(LeaveRequest)
      .set({ status, decidedAt: now })
      .where({ status: expectedStatus, startDate: LessThanOrEqual(today) })
      .returning('id, created_by_id AS "createdById"')
      .execute();
    return result.raw as ExpiredLeave[];
  }

  findActiveAdminIds(manager: EntityManager) {
    return manager.find(Account, { select: { id: true }, where: { role: AccountRole.ADMIN, isActive: true } });
  }

  enqueueEvents(manager: EntityManager, drafts: LeaveEventDraft[]) {
    return this.outbox.enqueue(manager, drafts.map((draft) => ({ draft })));
  }
}
