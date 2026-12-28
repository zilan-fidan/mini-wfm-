import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { ROLES_KEY, Role } from '../auth/decorators/roles.decorator';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { NotificationsController } from './notifications.controller';

describe('Bildirim listesi API', () => {
  const send = jest.fn((_pattern: string, _data: unknown) => of<unknown>([]));
  const workforceSend = jest.fn((_pattern: string, _data: unknown) => of<unknown>([]));
  const controller = new NotificationsController(
    { send } as unknown as ClientProxy,
    { send: workforceSend } as unknown as ClientProxy,
  );
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const run = async (query: Record<string, string>) => {
    const dto = await pipe.transform(query, { type: 'query', metatype: ListNotificationsQueryDto });
    return controller.findAll(dto);
  };

  beforeEach(() => {
    send.mockReset().mockImplementation(() => of([]));
    workforceSend.mockReset().mockImplementation(() => of([]));
  });

  it('workforceUserId sayıya çevrilip notification-service\'e gönderilir', async () => {
    await run({ workforceUserId: '5' });
    expect(send).toHaveBeenCalledWith('findNotifications', { workforceUserId: 5 });
  });

  it('iş emrine bağlı bildirimlere iş emri özeti eklenir, diğerlerinde workOrder null olur', async () => {
    const summary = { id: 7, code: 'IE-7', status: 'OPEN', priority: 'HIGH', teamName: 'Saha', isOverdue: false };
    send.mockImplementation(() => of([
      { id: 1, entityType: 'WORK_ORDER', entityId: 7 },
      { id: 2, entityType: 'WORK_ORDER', entityId: 7 },
      { id: 3, entityType: 'WORK_ORDER', entityId: 99 },
      { id: 4, entityType: null, entityId: null },
    ]));
    workforceSend.mockImplementation(() => of([summary]));

    const result = await run({ workforceUserId: '5' });

    expect(workforceSend).toHaveBeenCalledWith('findWorkOrderSummaries', [7, 99]);
    expect(result.map(({ id, workOrder }) => ({ id, workOrder }))).toEqual([
      { id: 1, workOrder: summary },
      { id: 2, workOrder: summary },
      { id: 3, workOrder: null },
      { id: 4, workOrder: null },
    ]);
  });

  it('iş emri bağlantısı yoksa workforce-service çağrılmaz', async () => {
    send.mockImplementation(() => of([{ id: 4, entityType: null, entityId: null }]));
    await run({ workforceUserId: '5' });
    expect(workforceSend).not.toHaveBeenCalled();
  });

  it('workforce-service hata verirse bildirimler iş emri bilgisi olmadan döner', async () => {
    send.mockImplementation(() => of([{ id: 1, entityType: 'WORK_ORDER', entityId: 7 }]));
    workforceSend.mockImplementation(() => throwError(() => new Error('kapalı')));
    await expect(run({ workforceUserId: '5' })).resolves.toEqual([
      { id: 1, entityType: 'WORK_ORDER', entityId: 7, workOrder: null },
    ]);
  });

  it.each([{}, { workforceUserId: 'abc' }, { workforceUserId: '0' }, { workforceUserId: '-1' }, { workforceUserId: '1.5' }])(
    'geçersiz sorgu 400: %j',
    async (query) => {
      await expect(run(query as Record<string, string>)).rejects.toBeInstanceOf(BadRequestException);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('iş emri bildirimleri notification-service\'e iş emri ID ile sorulur', () => {
    controller.findForWorkOrder(42);
    expect(send).toHaveBeenCalledWith('findWorkOrderNotifications', { workOrderId: 42 });
    expect(Reflect.getMetadata(ROLES_KEY, NotificationsController.prototype.findForWorkOrder)).toEqual([
      Role.ADMIN,
      Role.PLANNER,
      Role.VIEWER,
    ]);
  });

  it('ADMIN, PLANNER ve VIEWER okuyabilir', () => {
    expect(Reflect.getMetadata(ROLES_KEY, NotificationsController.prototype.findAll)).toEqual([
      Role.ADMIN,
      Role.PLANNER,
      Role.VIEWER,
    ]);
  });
});
