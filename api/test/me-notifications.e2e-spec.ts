import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import { Test } from '@nestjs/testing';
import { of, throwError } from 'rxjs';
import request from 'supertest';
import { Role } from '../src/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { CorrelationContextService } from '../src/common/correlation/correlation-context.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { NOTIFICATION_SERVICE } from '../src/constants';
import { MeNotificationsController } from '../src/notifications/me-notifications.controller';

describe('Kişisel bildirimler (HTTP)', () => {
  let app: INestApplication;
  const send = jest.fn();
  const jwt = new JwtService({ secret: 'notifications-test-secret' });
  const token = jwt.sign({ id: 5, sessionVersion: 0 });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [MeNotificationsController],
      providers: [{ provide: NOTIFICATION_SERVICE, useValue: { send } }],
    }).compile();
    const workforce = {
      send: (_pattern: string, id: number) => of({
        id, username: 'viewer', role: Role.VIEWER, isActive: true, sessionVersion: 0,
      }),
    } as unknown as ClientProxy;
    const reflector = module.get(Reflector);
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.useGlobalGuards(
      new JwtAuthGuard(jwt, reflector, new CorrelationContextService(), workforce),
      new RolesGuard(reflector),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  beforeEach(() => send.mockReset());
  afterAll(() => app.close());

  it('oturumsuz istek servise iletilmez', async () => {
    await request(app.getHttpServer()).get('/api/me/notifications').expect(401);
    expect(send).not.toHaveBeenCalled();
  });

  it('hesap kimliğini oturumdan, sayfa ve filtreyi sorgudan alır', async () => {
    const result = { items: [], page: 2, pageSize: 10, total: 0 };
    send.mockReturnValue(of(result));
    await request(app.getHttpServer()).get('/api/me/notifications')
      .set('Authorization', `Bearer ${token}`)
      .query({ accountId: 99, unreadOnly: true, page: 2 })
      .expect(200, result);
    expect(send).toHaveBeenCalledWith('findAccountNotifications', { accountId: 5, unreadOnly: true, page: 2 });
  });

  it.each([{ unreadOnly: 'yes' }, { page: 'abc' }, { page: '0' }])(
    'geçersiz liste sorgusu 400 döner: %j',
    async (query) => {
      await request(app.getHttpServer()).get('/api/me/notifications')
        .set('Authorization', `Bearer ${token}`).query(query).expect(400);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('okunmamış sayaç yalnızca oturumdaki hesabı kullanır', async () => {
    send.mockReturnValue(of({ count: 5 }));
    await request(app.getHttpServer()).get('/api/me/notifications/unread-count')
      .set('Authorization', `Bearer ${token}`).expect(200, { count: 5 });
    expect(send).toHaveBeenCalledWith('countUnreadAccountNotifications', { accountId: 5 });
  });

  it('ilk ve tekrarlanan okumada 200 ve aynı readAt döner', async () => {
    const response = { id: 12, readAt: '2026-12-02T00:00:00.000Z' };
    send.mockReturnValue(of(response));
    for (let attempt = 0; attempt < 2; attempt++) {
      await request(app.getHttpServer()).patch('/api/me/notifications/12/read')
        .set('Authorization', `Bearer ${token}`).send({ accountId: 99 }).expect(200, response);
    }
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith('markAccountNotificationRead', { accountId: 5, id: 12 });
  });

  it('başka hesabın bildirimi için servisin 404 cevabını korur', async () => {
    const response = { statusCode: 404, message: 'Bildirim bulunamadı' };
    send.mockReturnValue(throwError(() => response));
    await request(app.getHttpServer()).patch('/api/me/notifications/12/read')
      .set('Authorization', `Bearer ${token}`).expect(404, response);
  });

  it('toplu okuma isteğinde gövdedeki hesap kimliğini kullanmaz', async () => {
    send.mockReturnValue(of({ updated: 2 }));
    await request(app.getHttpServer()).post('/api/me/notifications/read-all')
      .set('Authorization', `Bearer ${token}`).send({ accountId: 99 }).expect(200, { updated: 2 });
    expect(send).toHaveBeenCalledWith('markAllAccountNotificationsRead', { accountId: 5 });
  });
});
