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
import { WORKFORCE_SERVICE } from '../src/constants';
import { WorkOrderCommentsController } from '../src/work-orders/work-order-comments.controller';

describe('İş emri yorumları (HTTP)', () => {
  let app: INestApplication;
  const send = jest.fn();
  const jwt = new JwtService({ secret: 'work-order-comment-test' });
  const viewerToken = jwt.sign({ id: 1, sessionVersion: 0 });
  const plannerToken = jwt.sign({ id: 2, sessionVersion: 0 });
  const path = '/api/work-orders/42/comments';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [WorkOrderCommentsController],
      providers: [{ provide: WORKFORCE_SERVICE, useValue: { send } }],
    }).compile();
    const workforce = {
      send: (_pattern: string, id: number) => of({
        id, username: 'hesap', role: id === 1 ? Role.VIEWER : Role.PLANNER, isActive: true, sessionVersion: 0,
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

  it('viewer listeleyebilir ve varsayılan sayfalama parametreleri gönderilir', async () => {
    const result = { data: [], total: 0, page: 1, limit: 10 };
    send.mockReturnValue(of(result));
    await request(app.getHttpServer()).get(path).auth(viewerToken, { type: 'bearer' }).expect(200, result);
    expect(send).toHaveBeenCalledWith('listWorkOrderComments', { workOrderId: 42, page: 1, limit: 10 });
  });

  it('viewer yorum yazamaz (403)', async () => {
    await request(app.getHttpServer()).post(path).auth(viewerToken, { type: 'bearer' }).send({ body: 'Yorum' }).expect(403);
    expect(send).not.toHaveBeenCalled();
  });

  it('yalnızca boşluk içeren gövde 400 döner', async () => {
    await request(app.getHttpServer()).post(path).auth(plannerToken, { type: 'bearer' }).send({ body: ' ' }).expect(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('yeni yorum 201 döner, gövde kırpılır ve istemcinin yazar kimliği atılır', async () => {
    const result = { id: 3, authorName: 'hesap', body: 'Yorum', edited: false };
    send.mockReturnValue(of(result));
    await request(app.getHttpServer()).post(path).auth(plannerToken, { type: 'bearer' })
      .send({ body: '  Yorum  ', authorId: 99 }).expect(201, result);
    expect(send).toHaveBeenCalledWith('createWorkOrderComment', { workOrderId: 42, body: 'Yorum' });
  });

  it('düzenleme 200 ve edited: true döner', async () => {
    const result = { id: 3, authorName: 'hesap', edited: true };
    send.mockReturnValue(of(result));
    await request(app.getHttpServer()).patch(`${path}/3`).auth(plannerToken, { type: 'bearer' })
      .send({ body: 'Düzenlendi' }).expect(200, result);
    expect(send).toHaveBeenCalledWith('updateWorkOrderComment', { workOrderId: 42, commentId: 3, body: 'Düzenlendi' });
  });

  it('silme 204 ve boş gövde döner', async () => {
    send.mockReturnValue(of(null));
    await request(app.getHttpServer()).delete(`${path}/3`).auth(plannerToken, { type: 'bearer' }).expect(204, '');
    expect(send).toHaveBeenCalledWith('deleteWorkOrderComment', { workOrderId: 42, commentId: 3 });
  });

  it('süre aşımı hatasının kodu ve metni korunur', async () => {
    const error = { statusCode: 409, message: 'Yorumlar yalnızca ilk 15 dakika içinde düzenlenebilir veya silinebilir' };
    send.mockReturnValue(throwError(() => error));
    await request(app.getHttpServer()).delete(`${path}/3`).auth(plannerToken, { type: 'bearer' }).expect(409, error);
  });
});
