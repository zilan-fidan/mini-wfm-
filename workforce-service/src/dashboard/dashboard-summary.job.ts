import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { RedisService } from '../common/redis/redis.service';
import { WorkforceEnv } from '../config/env.validation';
import { DashboardSummaryService } from './dashboard-summary.service';
import { DASHBOARD_SUMMARY_KEY, DASHBOARD_SUMMARY_TTL_SECONDS } from './dashboard-summary.types';

@Injectable()
export class DashboardSummaryJob implements OnApplicationBootstrap {
  private readonly logger = new Logger(DashboardSummaryJob.name);

  constructor(
    private readonly dashboard: DashboardSummaryService,
    private readonly redis: RedisService,
    private readonly scheduler: SchedulerRegistry,
    private readonly config: ConfigService<WorkforceEnv, true>,
  ) {}

  onApplicationBootstrap() {
    const cronTime = this.config.get('DASHBOARD_SUMMARY_CRON', { infer: true });
    const job = CronJob.from({
      cronTime,
      waitForCompletion: true,
      onTick: () => this.refreshDashboardSummary(),
    });
    this.scheduler.addCronJob('refreshDashboardSummary', job);
    job.start();
    this.logger.log(`Özet yenileme zamanlandı: "${cronTime}"`);
  }

  async refreshDashboardSummary(now = new Date()): Promise<void> {
    try {
      const summary = await this.dashboard.buildSummary(now);
      await this.redis.set(DASHBOARD_SUMMARY_KEY, JSON.stringify(summary), DASHBOARD_SUMMARY_TTL_SECONDS);
      this.logger.log(`Ana sayfa özeti Redis'e yazıldı generatedAt=${summary.generatedAt}`);
    } catch (error) {
      this.logger.warn('Ana sayfa özeti yenilenemedi', error instanceof Error ? error.message : String(error));
    }
  }
}
