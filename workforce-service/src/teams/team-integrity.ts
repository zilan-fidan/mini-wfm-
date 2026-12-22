import { HttpStatus } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { EntityManager, In } from 'typeorm';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
// Projede "açık" sayılan iş emri durumları: OPEN, ASSIGNED, IN_PROGRESS (overdue ve dashboard ile aynı liste)
import { OPEN_WORK_ORDER_STATUSES } from '../work-orders/overdue/overdue-work-orders.service';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import { Team } from './entities/team.entity';

/*
 * Ekip – personel – iş emri bütünlüğü.
 *
 * Kilit sırası (tüm akışlarda aynı; deadlock oluşmaması için):
 *   work_order → team → workforce_user
 *
 * - İş emri ataması: iş emri FOR UPDATE, ardından ekip FOR SHARE. Aynı ekibe paralel atamalar birbirini beklemez.
 * - Ekip pasifleştirme / silme / üye çıkarma / personel pasifleştirme ve silme: ekip FOR UPDATE, ardından personel.
 *   Bu işlemler iş emri satırını kilitlemez, yalnızca okur; bu yüzden sıra hiçbir zaman tersine dönmez.
 * - Ekibe üye ekleme: ekip FOR SHARE, ardından personel güncellemesi.
 *
 * FOR SHARE ile FOR UPDATE çakıştığı için atama ile ekip/üye değişiklikleri sırayla çalışır. Kilit alındıktan
 * sonra yapılan kontroller READ COMMITTED altında yeni bir sorgu olduğundan, önce biten işlemin sonucunu görür.
 */

export const TEAM_INTEGRITY_MESSAGES = {
  deactivateWithOpenWorkOrders:
    'Açık iş emri bulunan ekip pasife alınamaz. Önce ekibin iş emirlerini tamamlayın, iptal edin veya ekip atamasını kaldırın',
  deleteWithOpenWorkOrders: 'Açık iş emri bulunan ekip silinemez',
  deleteWithWorkOrderHistory:
    'Geçmiş iş emri kaydı bulunan ekip silinemez. Ekibi kullanmayacaksanız pasife alabilirsiniz',
  deleteWithReferences: 'Ekibe bağlı kayıtlar (ör. araç deposu) bulunduğu için ekip silinemez',
  memberChangedConcurrently: 'Personelin ekip bilgisi işlem sırasında değişti, lütfen tekrar deneyin',
  lastActiveMember: (action: LastMemberAction) =>
    `Ekibin açık iş emirleri olduğu için son aktif personel ${action}. ` +
    'Önce ekibe başka bir aktif personel ekleyin veya ekibin iş emirlerini kapatın',
} as const;

export type LastMemberAction = 'ekipten çıkarılamaz' | 'pasife alınamaz' | 'silinemez';

const conflict = (message: string) => new RpcException({ statusCode: HttpStatus.CONFLICT, message });

export function lockTeam(manager: EntityManager, teamId: number, mode: 'share' | 'update'): Promise<Team | null> {
  return manager.getRepository(Team).findOne({
    where: { id: teamId },
    lock: { mode: mode === 'share' ? 'pessimistic_read' : 'pessimistic_write' },
  });
}

export function teamHasOpenWorkOrders(manager: EntityManager, teamId: number): Promise<boolean> {
  return manager.getRepository(WorkOrder).exists({
    where: { teamId, status: In([...OPEN_WORK_ORDER_STATUSES]) },
  });
}

// Ekibin kilidi çağıran tarafından alınmış olmalı
export async function assertTeamCanBeDeactivated(manager: EntityManager, teamId: number): Promise<void> {
  if (await teamHasOpenWorkOrders(manager, teamId)) {
    throw conflict(TEAM_INTEGRITY_MESSAGES.deactivateWithOpenWorkOrders);
  }
}

// Ekibin kilidi çağıran tarafından alınmış olmalı. Kapalı iş emirleri de ekip silmeyi engeller:
// geçmiş iş emirlerinin ekip bilgisi korunur.
export async function assertTeamHasNoWorkOrders(manager: EntityManager, teamId: number): Promise<void> {
  if (await teamHasOpenWorkOrders(manager, teamId)) {
    throw conflict(TEAM_INTEGRITY_MESSAGES.deleteWithOpenWorkOrders);
  }
  if (await manager.getRepository(WorkOrder).exists({ where: { teamId } })) {
    throw conflict(TEAM_INTEGRITY_MESSAGES.deleteWithWorkOrderHistory);
  }
}

/**
 * Personel ekipten ayrılır, pasife alınır veya silinirse ekibin açık iş emirleri aktif personelsiz kalmamalı.
 * Ekip FOR UPDATE ile kilitli olmalı; iki son üyenin aynı anda çıkarılması bu sayede sırayla değerlendirilir.
 */
export async function assertNotLastActiveMember(
  manager: EntityManager,
  member: Pick<WorkforceUser, 'id' | 'isActive' | 'teamId'>,
  action: LastMemberAction,
): Promise<void> {
  if (member.teamId == null || !member.isActive) return;

  const otherActiveMembers = await manager.getRepository(WorkforceUser).createQueryBuilder('person')
    .where('person.teamId = :teamId', { teamId: member.teamId })
    .andWhere('person.isActive = true')
    .andWhere('person.id <> :id', { id: member.id })
    .getExists();
  if (otherActiveMembers) return;

  if (await teamHasOpenWorkOrders(manager, member.teamId)) {
    throw conflict(TEAM_INTEGRITY_MESSAGES.lastActiveMember(action));
  }
}

/**
 * Personeli, bulunduğu ekiple birlikte kilit sırasına uygun şekilde kilitler (önce ekip, sonra personel).
 * Ekip bilgisi kilit alınana kadar değiştiyse yanlış ekip kilitlenmiş olur; bu durumda 409 döner.
 */
export async function lockMemberWithTeam(
  manager: EntityManager,
  workforceUserId: number,
): Promise<{ member: WorkforceUser; team: Team | null } | null> {
  const repository = manager.getRepository(WorkforceUser);
  const snapshot = await repository.findOne({ select: { id: true, teamId: true }, where: { id: workforceUserId } });
  if (!snapshot) return null;

  const team = snapshot.teamId == null ? null : await lockTeam(manager, snapshot.teamId, 'update');
  const member = await repository.findOne({ where: { id: workforceUserId }, lock: { mode: 'pessimistic_write' } });
  if (!member) return null;
  if (member.teamId !== snapshot.teamId) {
    throw conflict(TEAM_INTEGRITY_MESSAGES.memberChangedConcurrently);
  }
  return { member, team };
}
