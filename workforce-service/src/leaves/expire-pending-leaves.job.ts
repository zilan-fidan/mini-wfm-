import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { istanbulDate } from './leave-overlap';
import { expireLeaveTransition } from './leave-status';
import { LeavesService } from './leaves.service';

@Injectable()
export class ExpirePendingLeavesJob {
  constructor(private readonly leaves: LeavesService) {}

  @Cron('5 0 * * *', { name: 'expirePendingLeaves', timeZone: 'Europe/Istanbul', waitForCompletion: true })
  async tick(): Promise<void> {
    await this.run();
  }

  run(now = new Date()): Promise<{ processed: number }> {
    const today = istanbulDate(now);
    const occurredAt = now.toISOString();
    const { from, to } = expireLeaveTransition;
    return this.leaves.transaction(async (manager) => {
      const expired = await this.leaves.updateExpiredLeaves(manager, today, from, to, now);
      await this.leaves.enqueueEvents(manager, expired.map(({ id, createdById }) => ({
        eventType: 'leaveExpired',
        occurredAt,
        leaveId: id,
        recipientAccountIds: [createdById],
        body: 'İzin talebi karara bağlanmadan süresi doldu',
      })));
      return { processed: expired.length };
    });
  }
}
