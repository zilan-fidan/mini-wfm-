import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { RedisService } from '../common/redis/redis.service';
import { WorkforceEnv } from '../config/env.validation';
import { DashboardSummaryJob } from './dashboard-summary.job';
import { DashboardSummaryService } from './dashboard-summary.service';
import { DASHBOARD_SUMMARY_KEY } from './dashboard-summary.types';

describe('Ana sayfa özeti zamanlayıcısı', () => {
  const now = new Date('2026-12-15T11:00:00.000Z');
  const summary = { generatedAt: now.toISOString() };
  const buildSummary = jest.fn();
  const set = jest.fn();
  const scheduler = new SchedulerRegistry();
  const config = new ConfigService<WorkforceEnv, true>({ DASHBOARD_SUMMARY_CRON: '* * * * *' });
  const job = new DashboardSummaryJob(
    { buildSummary } as unknown as DashboardSummaryService,
    { set } as unknown as RedisService,
    scheduler,
    config,
  );

  beforeEach(() => {
    buildSummary.mockReset().mockResolvedValue(summary);
    set.mockReset().mockResolvedValue(undefined);
  });

  it('yapılandırılan cron işini kaydeder ve başlatır', () => {
    job.onApplicationBootstrap();
    try {
      const cron = scheduler.getCronJob('refreshDashboardSummary');
      expect(cron.cronTime.source).toBe('* * * * *');
      expect(cron.isActive).toBe(true);
    } finally {
      scheduler.deleteCronJob('refreshDashboardSummary');
    }
  });

  it('özeti aynı anahtara 600 saniyelik TTL ile yazar', async () => {
    await job.refreshDashboardSummary(now);
    expect(buildSummary).toHaveBeenCalledWith(now);
    expect(set).toHaveBeenCalledWith(DASHBOARD_SUMMARY_KEY, JSON.stringify(summary), 600);
  });

  it('Redis yazma hatasını cron çağıranına iletmez ve sonraki çalıştırmada yazabilir', async () => {
    set.mockRejectedValueOnce(new Error('Redis kapalı'));
    await expect(job.refreshDashboardSummary(now)).resolves.toBeUndefined();
    await job.refreshDashboardSummary(now);
    expect(set).toHaveBeenCalledTimes(2);
  });
});
