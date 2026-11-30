import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CorrelationContextService } from '../../common/correlation/correlation-context.service';
import { WORK_ORDER_OVERDUE } from '../../events/work-order-events';
import { OVERDUE_CHECK_JOB, OverdueCheckJob } from './overdue-check.job';
import { OverdueClaim, OverdueWorkOrdersService } from './overdue-work-orders.service';

const claim = (id: number): OverdueClaim => ({
  workOrderId: id,
  claimedAt: new Date('2026-11-24T10:00:00Z'),
  eventId: `00000000-0000-5000-8000-00000000000${id}`,
  draft: {
    eventType: WORK_ORDER_OVERDUE,
    occurredAt: '2026-11-24T10:00:00.000Z',
    workOrder: { id, code: `IE-${id}`, title: 'x', version: 1, priority: 'HIGH', status: 'ASSIGNED', dueAt: '2026-11-24T09:00:00.000Z' },
    team: null,
    members: [],
  },
});

describe('OverdueCheckJob', () => {
  let overdue: { claimOverdue: jest.Mock };
  let correlation: CorrelationContextService;
  let registry: SchedulerRegistry;
  let job: OverdueCheckJob;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    overdue = { claimOverdue: jest.fn().mockResolvedValue([]) };
    correlation = new CorrelationContextService();
    registry = new SchedulerRegistry();
    const config = { get: jest.fn().mockReturnValue('* * * * *') } as unknown as ConfigService;
    job = new OverdueCheckJob(
      overdue as unknown as OverdueWorkOrdersService,
      correlation,
      registry,
      config as never,
    );
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => {
    job.onApplicationShutdown();
    jest.restoreAllMocks();
  });

  it('ayardaki cron ifadesiyle kaydolur ve çalışır durumdadır', () => {
    job.onApplicationBootstrap();

    const cron = registry.getCronJob(OVERDUE_CHECK_JOB);
    expect(cron.cronTime.source).toBe('* * * * *');
    expect(cron.isActive).toBe(true);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('"* * * * *"'));
  });

  it('hiç geciken iş emri yoksa da kaç tane bulduğunu loglar', async () => {
    await expect(job.run()).resolves.toEqual({ found: 0, skipped: false });

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('0 iş emri bulundu'));
  });

  it('olayları kaydeden servis, çalışmaya ait correlation id ile çağrılır', async () => {
    let seen: string | undefined;
    overdue.claimOverdue.mockImplementation(async () => {
      seen = correlation.getCorrelationId();
      return [claim(1), claim(2)];
    });

    await expect(job.run()).resolves.toEqual({ found: 2, skipped: false });

    expect(seen).toMatch(/^overdue-check-[0-9a-f-]{36}$/);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining(`correlationId=${seen}`));
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('2 iş emri bulundu'));
  });

  it('önceki çalışma sürerken yeni tetikleme atlanır', async () => {
    let finish!: (value: OverdueClaim[]) => void;
    overdue.claimOverdue.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));

    const first = job.run();
    await expect(job.run()).resolves.toMatchObject({ skipped: true });
    expect(overdue.claimOverdue).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('atlandı'));

    finish([]);
    await first;
    await expect(job.run()).resolves.toMatchObject({ skipped: false });
  });

  it('veritabanı hatasında hata fırlatmaz, loglar ve sonraki çalışmaya izin verir', async () => {
    overdue.claimOverdue.mockRejectedValueOnce(new Error('db down'));

    await expect(job.run()).resolves.toMatchObject({ found: 0 });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('başarısız'), expect.stringContaining('db down'));

    await expect(job.run()).resolves.toMatchObject({ skipped: false });
  });
});
