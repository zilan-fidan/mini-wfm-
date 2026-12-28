import { RpcException } from '@nestjs/microservices';
import { EntityManager, In, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { LeaveRequest } from './leave-request.entity';

const localCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Istanbul', dateStyle: 'short' });

export function istanbulDate(instant: Date): string {
  return localCalendar.format(instant);
}

export function shiftDates(start: Date, end: Date) {
  return { startDate: istanbulDate(start), endDate: istanbulDate(new Date(end.getTime() - 1)) };
}

export function approvedLeaves(manager: EntityManager, ids: number[], start: Date, end: Date) {
  const { startDate, endDate } = shiftDates(start, end);
  return manager.findBy(LeaveRequest, {
    workforceUserId: In(ids), status: 'APPROVED',
    startDate: LessThanOrEqual(endDate), endDate: MoreThanOrEqual(startDate),
  });
}

export function assertNoApprovedLeave(leaves: LeaveRequest[], start: Date, end: Date): void {
  if (!leaves.length) return;
  const { startDate } = shiftDates(start, end);
  const earliest = leaves.reduce((date, leave) => leave.startDate < date ? leave.startDate : date, leaves[0].startDate);
  const day = earliest > startDate ? earliest : startDate;
  throw new RpcException({ statusCode: 409, message: `Personel ${day.split('-').reverse().join('.')} tarihinde izinli` });
}
