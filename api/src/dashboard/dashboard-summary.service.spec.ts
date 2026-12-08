import { ClientProxy } from '@nestjs/microservices';
import { of, Subject } from 'rxjs';
import { RedisService } from '../common/redis/redis.service';
import { DashboardSummaryService } from './dashboard-summary.service';
import { BUILD_DASHBOARD_SUMMARY, DASHBOARD_SUMMARY_KEY, type DashboardSummary } from './dashboard-summary.types';

describe('Ana sayfa özeti Redis önbelleği', () => {
  const summary: DashboardSummary = {
    openWorkOrders: 3,
    overdueWorkOrders: 2,
    completedToday: 1,
    staffOnShiftToday: { onShift: 2, activeTotal: 4 },
    pendingLeaves: 0,
    onLeaveToday: 0,
    last7Days: Array.from({ length: 7 }, (_, i) => ({
      date: `2026-12-${String(9 + i).padStart(2, '0')}`, opened: 0, completed: 0,
    })),
    byTeam: [],
    generatedAt: '2026-12-15T11:00:00.000Z',
  };
  const cached = JSON.stringify(summary);
  const get = jest.fn();
  const set = jest.fn();
  const send = jest.fn();
  let service: DashboardSummaryService;

  beforeEach(() => {
    get.mockReset().mockResolvedValue(null);
    set.mockReset().mockResolvedValue(undefined);
    send.mockReset().mockReturnValue(of(summary));
    service = new DashboardSummaryService({ get, set } as unknown as RedisService, { send } as unknown as ClientProxy);
  });

  it('önbellek doluysa workforce-service’e özet isteği göndermez', async () => {
    get.mockResolvedValue(cached);
    await expect(service.getSummary()).resolves.toEqual(summary);
    expect(get).toHaveBeenCalledWith(DASHBOARD_SUMMARY_KEY);
    expect(send).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it.each([null, '{', '{}'])('önbellek değeri %j ise hesaplayıp 600 saniyeliğine yazar', async (value) => {
    get.mockResolvedValue(value);
    await expect(service.getSummary()).resolves.toEqual(summary);
    expect(send).toHaveBeenCalledWith(BUILD_DASHBOARD_SUMMARY, {});
    expect(set).toHaveBeenCalledWith(DASHBOARD_SUMMARY_KEY, cached, 600);
  });

  it('Redis kapalıyken hesaplanan sonucu döndürür', async () => {
    get.mockRejectedValue(new Error('Redis kapalı'));
    set.mockRejectedValue(new Error('Redis kapalı'));
    await expect(service.getSummary()).resolves.toEqual(summary);
  });

  it('eşzamanlı önbellek ıskalarında tek hesaplama yapar', async () => {
    const result = new Subject<DashboardSummary>();
    send.mockReturnValue(result);
    const requests = [service.getSummary(), service.getSummary()];
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(1);
    result.next(summary);
    await expect(Promise.all(requests)).resolves.toEqual([summary, summary]);
    expect(set).toHaveBeenCalledTimes(1);
  });
});
