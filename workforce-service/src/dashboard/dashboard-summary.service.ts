import { LeaveRequest } from '../leaves/leave-request.entity';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Shift } from '../shifts/entities/shift.entity';
import { Team } from '../teams/entities/team.entity';
import { WorkOrderStatusHistory } from '../work-orders/entities/work-order-status-history.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderStatus } from '../work-orders/enums/work-order-status.enum';
import { OPEN_WORK_ORDER_STATUSES } from '../work-orders/overdue/overdue-work-orders.service';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import type { DashboardSummary } from './dashboard-summary.types';

const ISTANBUL = 'Europe/Istanbul';
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: ISTANBUL });
const midnight = (parameter: string) => `(CAST(:${parameter} AS date)::timestamp AT TIME ZONE '${ISTANBUL}')`;
const dateKey = (column: string) => `TO_CHAR(${column} AT TIME ZONE '${ISTANBUL}', 'YYYY-MM-DD')`;

type DailyCount = { date: string; count: number };
type OrderCounts = { openWorkOrders: number; overdueWorkOrders: number };

@Injectable()
export class DashboardSummaryService {
  constructor(private readonly dataSource: DataSource) {}

  async buildSummary(now: Date): Promise<DashboardSummary> {
    const today = localDate.format(now);
    const dates = Array.from({ length: 8 }, (_, index) => {
      // UTC burada yalnızca takvim günlerini ilerletmek için kullanılır.
      const calendarDate = new Date(`${today}T00:00:00Z`);
      calendarDate.setUTCDate(calendarDate.getUTCDate() + index - 6);
      return calendarDate.toISOString().slice(0, 10);
    });
    const firstDay = dates[0];
    const tomorrow = dates[7];
    const orderParams = { now, openStatuses: OPEN_WORK_ORDER_STATUSES };

    const [orders, opened, completed, onShift, activeTotal, byTeam, leaveCounts] = await Promise.all([
      this.dataSource.getRepository(WorkOrder).createQueryBuilder('wo')
        .select('COUNT(*)::int', 'openWorkOrders')
        .addSelect('COUNT(*) FILTER (WHERE wo.dueAt < :now)::int', 'overdueWorkOrders')
        .where('wo.status IN (:...openStatuses)', orderParams)
        .getRawOne<OrderCounts>(),
      this.dataSource.getRepository(WorkOrder).createQueryBuilder('wo')
        .select(dateKey('wo.createdAt'), 'date')
        .addSelect('COUNT(*)::int', 'count')
        .where(`wo.createdAt >= ${midnight('firstDay')} AND wo.createdAt < ${midnight('tomorrow')}`, { firstDay, tomorrow })
        .groupBy('date')
        .getRawMany<DailyCount>(),
      this.dataSource.getRepository(WorkOrderStatusHistory).createQueryBuilder('history')
        .select(dateKey('history.changedAt'), 'date')
        .addSelect('COUNT(DISTINCT history.workOrderId)::int', 'count')
        .where('history.toStatus = :completed', { completed: WorkOrderStatus.COMPLETED })
        .andWhere(`history.changedAt >= ${midnight('firstDay')} AND history.changedAt < ${midnight('tomorrow')}`, { firstDay, tomorrow })
        .groupBy('date')
        .getRawMany<DailyCount>(),
      this.dataSource.getRepository(Shift).createQueryBuilder('shift')
        .select('COUNT(DISTINCT shift.workforceUserId)::int', 'count')
        .where(`shift.startAt < ${midnight('tomorrow')} AND shift.endAt > ${midnight('today')}`, { today, tomorrow })
        .getRawOne<{ count: number }>(),
      this.dataSource.getRepository(WorkforceUser).countBy({ isActive: true }),
      this.dataSource.getRepository(Team).createQueryBuilder('team')
        .leftJoin(WorkOrder, 'wo', 'wo.teamId = team.id AND wo.status IN (:...openStatuses)', orderParams)
        .select('team.id', 'teamId')
        .addSelect('team.name', 'teamName')
        .addSelect('COUNT(wo.id)::int', 'openWorkOrders')
        .addSelect('COUNT(wo.id) FILTER (WHERE wo.dueAt < :now)::int', 'overdueWorkOrders')
        .where('team.isActive = true')
        .groupBy('team.id')
        .addGroupBy('team.name')
        .orderBy('"openWorkOrders"', 'DESC')
        .addOrderBy('team.id', 'ASC')
        .getRawMany<DashboardSummary['byTeam'][number]>(),
      this.dataSource.getRepository(LeaveRequest).createQueryBuilder('lr')
        .select("COUNT(*) FILTER (WHERE lr.status = 'PENDING')::int", 'pendingLeaves')
        .addSelect(`COUNT(DISTINCT lr.workforceUserId) FILTER (
          WHERE lr.status = 'APPROVED' AND lr.startDate <= :today AND lr.endDate >= :today
        )::int`, 'onLeaveToday')
        .where("lr.status IN ('PENDING', 'APPROVED')")
        .setParameter('today', today)
        .getRawOne<Pick<DashboardSummary, 'pendingLeaves' | 'onLeaveToday'>>(),
    ]);

    const openedByDate = new Map(opened.map(({ date, count }) => [date, count]));
    const completedByDate = new Map(completed.map(({ date, count }) => [date, count]));

    return {
      openWorkOrders: orders?.openWorkOrders ?? 0,
      overdueWorkOrders: orders?.overdueWorkOrders ?? 0,
      completedToday: completedByDate.get(today) ?? 0,
      staffOnShiftToday: { onShift: onShift?.count ?? 0, activeTotal },
      pendingLeaves: leaveCounts?.pendingLeaves ?? 0,
      onLeaveToday: leaveCounts?.onLeaveToday ?? 0,
      last7Days: dates.slice(0, 7).map((date) => ({
        date,
        opened: openedByDate.get(date) ?? 0,
        completed: completedByDate.get(date) ?? 0,
      })),
      byTeam,
      generatedAt: now.toISOString(),
    };
  }
}
