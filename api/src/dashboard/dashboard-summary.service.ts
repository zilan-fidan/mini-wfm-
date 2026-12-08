import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import * as Joi from 'joi';
import { firstValueFrom } from 'rxjs';
import { RedisService } from '../common/redis/redis.service';
import { WORKFORCE_SERVICE } from '../constants';
import {BUILD_DASHBOARD_SUMMARY, DASHBOARD_SUMMARY_KEY, DASHBOARD_SUMMARY_TTL_SECONDS,type DashboardSummary,} from './dashboard-summary.types';

const count = Joi.number().integer().min(0).required();
const orderCounts = { openWorkOrders: count, overdueWorkOrders: count };
const summarySchema = Joi.object<DashboardSummary>({
  ...orderCounts,
  completedToday: count,
  staffOnShiftToday: Joi.object({ onShift: count, activeTotal: count }).required(),
  pendingLeaves: count,
  onLeaveToday: count,
  last7Days: Joi.array().length(7).items(Joi.object({
    date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
    opened: count,
    completed: count,
  })).required(),
  byTeam: Joi.array().items(Joi.object({
    ...orderCounts,
    teamId: Joi.number().integer().positive().required(),
    teamName: Joi.string().required(),
  })).required(),
  generatedAt: Joi.string().isoDate().required(),
}).prefs({ convert: false });

@Injectable()
export class DashboardSummaryService {
  private readonly logger = new Logger(DashboardSummaryService.name);
  private pending?: Promise<DashboardSummary>;

  constructor(
    private readonly redis: RedisService,
    @Inject(WORKFORCE_SERVICE) private readonly workforce: ClientProxy,
  ) {}

  async getSummary(): Promise<DashboardSummary> {
    try {
      const cached = await this.redis.get(DASHBOARD_SUMMARY_KEY);
      if (cached !== null) {
        const { error, value } = summarySchema.validate(JSON.parse(cached));
        if (error) throw error;
        this.logger.log('Ana sayfa özeti Redis önbelleğinden döndü');
        return value;
      }
    } catch {
      this.logger.warn('Ana sayfa özeti Redis’ten okunamadı');
    }

    this.pending ??= this.buildAndCache().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  private async buildAndCache(): Promise<DashboardSummary> {
    this.logger.log('Ana sayfa özeti workforce-service üzerinden hesaplanıyor');
    const summary = await firstValueFrom(this.workforce.send<DashboardSummary>(BUILD_DASHBOARD_SUMMARY, {}));
    try {
      await this.redis.set(DASHBOARD_SUMMARY_KEY, JSON.stringify(summary), DASHBOARD_SUMMARY_TTL_SECONDS);
    } catch {
      this.logger.warn('Ana sayfa özeti Redis’e yazılamadı');
    }
    return summary;
  }
}
