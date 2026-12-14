import { Controller } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import type { WorkforceEnv } from '../config/env.validation';
import { loadHolidayCalendar } from '../shifts/calc/holiday-calendar';
import { countWorkdays, DAY_MS, isCalendarDate } from './calc/workdays';
import { istanbulDate } from './leave-overlap';
import { leaveTypes, type LeaveType } from './leave-request.entity';
import { leaveTransitions, type LeaveAction } from './leave-status';
import { ExpirePendingLeavesJob } from './expire-pending-leaves.job';
import { LeavesService } from './leaves.service';

type CreateLeave = { workforceUserId: number; type: LeaveType; startDate: string; endDate: string; reason?: string };
type DecideLeave = { id: number; action: Exclude<LeaveAction, 'expire'>; note?: string };

function fail(statusCode: number, message: string): never {
  throw new RpcException({ statusCode, message });
}

const dateLabel = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric',
});
const shiftLabel = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const timeLabel = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit',
});
const decisionLabels = { APPROVED: 'onaylandı', REJECTED: 'reddedildi', CANCELLED: 'iptal edildi' };

@Controller()
export class LeavesController {
  private readonly holidays;

  constructor(
    private readonly leaves: LeavesService,
    private readonly correlation: CorrelationContextService,
    private readonly expiration: ExpirePendingLeavesJob,
    config: ConfigService<WorkforceEnv>,
  ) {
    this.holidays = (config.get('TIMESHEET_HOLIDAYS_JSON', { infer: true }) ?? loadHolidayCalendar()).holidays;
  }

  @MessagePattern('listLeaves')
  async list(@Payload() filters: Parameters<LeavesService['list']>[0]) {
    const actor = this.getActor();
    const { from, to } = filters;
    if ((from && !isCalendarDate(from)) || (to && !isCalendarDate(to)) || (from && to && from > to)) {
      fail(400, 'Geçersiz tarih aralığı');
    }
    const result = await this.leaves.list(filters);
    if (actor.role !== 'VIEWER') return result;
    return { ...result, items: result.items.map((leave) => ({ ...leave, reason: null, decisionNote: null })) };
  }

  @MessagePattern('findLeave')
  async findOne(@Payload() id: number) {
    const actor = this.getActor();
    const leave = await this.leaves.getDetail(id);
    if (!leave) fail(404, 'İzin talebi bulunamadı');
    return actor.role === 'VIEWER' ? { ...leave, reason: null, decisionNote: null } : leave;
  }

  @MessagePattern('expirePendingLeaves')
  expirePendingLeaves() {
    if (this.getActor().role !== 'ADMIN') fail(403, 'Bu işlem için yetkiniz yok');
    return this.expiration.run();
  }

  @MessagePattern('createLeave')
  async create(@Payload() input: CreateLeave) {
    const actor = this.getActor();
    if (actor.role === 'VIEWER') fail(403, 'Bu işlem için yetkiniz yok');
    const now = new Date(Date.now());
    const { startDate, endDate, workforceUserId, type, reason } = input;
    if (!isCalendarDate(startDate) || !isCalendarDate(endDate) || startDate > endDate) {
      fail(400, 'Geçersiz tarih aralığı');
    }
    if (startDate < istanbulDate(now)) fail(400, 'Başlangıç tarihi bugünden önce olamaz');
    if (Date.parse(endDate) - Date.parse(startDate) >= 31 * DAY_MS) fail(400, 'İzin aralığı 31 günü aşamaz');
    if (!leaveTypes.includes(type) || (reason?.length ?? 0) > 500) fail(400, 'Geçersiz izin bilgisi');
    const workdays = countWorkdays(startDate, endDate, this.holidays);
    if (workdays === 0) fail(400, 'Seçilen aralıkta iş günü yok');

    return this.leaves.transaction(async (manager) => {
      const person = await this.leaves.lockPerson(manager, workforceUserId);
      if (!person) fail(404, 'Personel bulunamadı');
      if (!person.isActive) fail(409, 'Personel pasif');
      if (await this.leaves.hasOverlappingLeave(manager, input)) fail(409, 'Bu tarihlerde personelin izin talebi var');

      const leave = await this.leaves.insert(manager, {
        workforceUserId, type, startDate, endDate, workdays, reason: reason ?? null,
        status: 'PENDING', createdById: actor.id,
      });
      const admins = await this.leaves.findActiveAdminIds(manager);
      await this.leaves.enqueueEvents(manager, [{
        eventType: 'leaveRequested', occurredAt: now.toISOString(), leaveId: leave.id,
        recipientAccountIds: admins.map(({ id }) => id),
        body: `Yeni izin talebi: ${person.firstname} ${person.lastname}, ${workdays.toLocaleString('tr-TR')} iş günü`,
      }]);
      return leave;
    });
  }

  @MessagePattern('decideLeave')
  async decide(@Payload() payload: DecideLeave) {
    const actor = this.getActor();
    if (actor.role === 'VIEWER') fail(403, 'Bu işlem için yetkiniz yok');
    const now = new Date(Date.now());
    const { id, action, note } = payload;
    const leave = await this.leaves.findOne(id);
    if (!leave) fail(404, 'İzin talebi bulunamadı');
    const transition = leaveTransitions.find(({ from, action: candidate }) => from === leave.status && candidate === action);
    if (!transition || transition.action === 'expire') {
      if (action === 'approve' && leave.status === 'APPROVED') fail(409, 'Talep başka biri tarafından güncellendi');
      fail(409, 'Bu durumda işlem yapılamaz');
    }
    if (!transition.roles.includes(actor.role)) fail(403, 'Bu işlem için yetkiniz yok');
    if (action === 'reject' && (!note?.trim() || note.length > 500)) fail(400, 'Ret notu zorunludur ve en fazla 500 karakter olabilir');
    if (leave.status === 'APPROVED' && leave.startDate <= istanbulDate(now)) {
      fail(409, 'Başlamış izin iptal edilemez');
    }
    const status = transition.to;

    return this.leaves.transaction(async (manager) => {
      const person = await this.leaves.lockPerson(manager, leave.workforceUserId);
      if (!person) fail(404, 'Personel bulunamadı');
      if (action === 'approve') {
        const conflict = await this.leaves.findOverlappingShift(manager, leave);
        if (conflict) {
          const end = istanbulDate(conflict.startAt) === istanbulDate(conflict.endAt)
            ? timeLabel.format(conflict.endAt)
            : shiftLabel.format(conflict.endAt);
          fail(409, `Bu tarihlerde personelin vardiyası var: ${shiftLabel.format(conflict.startAt)}–${end}`);
        }
      }
      const updated = await this.leaves.updateDecision(manager, id, leave.status, {
        status, decidedById: actor.id, decidedAt: now, decisionNote: note?.trim() ?? null,
      });
      if (!updated) fail(409, 'Talep başka biri tarafından güncellendi');

      const first = new Date(leave.startDate);
      const last = new Date(leave.endDate);
      const dates = dateLabel.formatRange(first, last).replace(/\s*–\s*/g, '–')
        .replace(/ (\d{4})$/, (_, year: string) => year === istanbulDate(now).slice(0, 4) ? '' : ` ${year}`);
      await this.leaves.enqueueEvents(manager, [{
        eventType: 'leaveDecided', occurredAt: now.toISOString(), leaveId: id,
        recipientAccountIds: [leave.createdById],
        body: `İzin talebiniz ${decisionLabels[status]}: ${person.firstname} ${person.lastname}, ${dates}`,
      }]);
      return updated;
    });
  }

  private getActor() {
    const actor = this.correlation.getActor();
    if (!actor) fail(401, 'İşlemi gerçekleştiren hesap doğrulanamadı');
    return actor;
  }
}
