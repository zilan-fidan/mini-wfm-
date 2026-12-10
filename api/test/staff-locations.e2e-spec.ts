import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { of, throwError } from 'rxjs';
import request from 'supertest';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { writeAccessLog } from '../src/common/correlation/access-log';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { WORKFORCE_SERVICE } from '../src/constants';
import { StaffLocationsController } from '../src/workforce-users/staff-locations.controller';

describe('Personel konumları (HTTP)', () => {
  let app: INestApplication;
  const send = jest.fn();
  const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const reading = { lat: 41.1234567, lng: 29.7654321, recordedAt: '2026-01-01T10:01:00+03:00' };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [StaffLocationsController],
      providers: [{ provide: WORKFORCE_SERVICE, useValue: { send } }],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.use((req: Request, res: Response, next: NextFunction) => {
      Object.assign(req, { user: { role: req.get('x-test-role') ?? 'ADMIN' } });
      const startedAt = performance.now();
      res.once('finish', () => writeAccessLog(logger as unknown as Logger, req, res, startedAt, 'test'));
      next();
    });
    app.useGlobalGuards(new RolesGuard(app.get(Reflector)));
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  beforeEach(() => jest.clearAllMocks());
  afterAll(() => app.close());

  it('konumu Workforce Service’e aktarır ve eski kayıt yanıtını döndürür', async () => {
    send.mockReturnValue(of({ updated: false }));
    await request(app.getHttpServer()).post('/api/workforce-users/7/location').send(reading)
      .expect(200, { updated: false });
    expect(send).toHaveBeenCalledWith('recordStaffLocation', { id: 7, location: reading });
  });

  it.each(['PLANNER', 'VIEWER'])('%s kayıt gönderemez fakat canlı ve yakındaki personeli okuyabilir', async (role) => {
    send.mockReturnValue(of([]));
    const server = app.getHttpServer();
    await request(server).post('/api/workforce-users/7/location').set('x-test-role', role).send(reading)
      .expect(403);
    await request(server).get('/api/live/locations?teamId=12').set('x-test-role', role).expect(200, []);
    await request(server).get('/api/work-orders/8/nearby-staff').set('x-test-role', role).expect(200, []);
    expect(send.mock.calls).toEqual([
      ['findLiveStaffLocations', { teamId: 12 }],
      ['findNearbyStaff', { id: 8, radius: 5000 }],
    ]);
  });

  it('yanlış koordinat, saat dilimsiz tarih ve geçersiz sorgu parametrelerini reddeder', async () => {
    const server = app.getHttpServer();
    await request(server).post('/api/workforce-users/7/location').send({ ...reading, lat: 91 }).expect(400);
    await request(server).post('/api/workforce-users/7/location')
      .send({ ...reading, recordedAt: '2026-01-01T10:01:00' }).expect(400);
    await request(server).get('/api/live/locations?teamId=0').expect(400);
    await request(server).get('/api/work-orders/8/nearby-staff?radius=0').expect(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('yakınlık sorgusundaki özel yarıçapı ve konumsuz iş emrinin 409 yanıtını iletir', async () => {
    const error = { statusCode: 409, message: 'İş emrinin konumu yok' };
    send.mockReturnValue(throwError(() => error));
    await request(app.getHttpServer()).get('/api/work-orders/8/nearby-staff?radius=1200').expect(409, error);
    expect(send).toHaveBeenCalledWith('findNearbyStaff', { id: 8, radius: 1200 });
  });

  it('başarılı ve hatalı isteklerin erişim logunda koordinat veya ham sorgu parametresi bulunmaz', async () => {
    send.mockReturnValueOnce(of({ updated: true })).mockReturnValueOnce(of([]));
    const server = app.getHttpServer();
    await request(server).post('/api/workforce-users/7/location?lng=29.7654321').send(reading).expect(200);
    await request(server).get('/api/live/locations?lat=41.1234567').expect(200);
    await request(server).get('/api/work-orders/8/nearby-staff?radius=0&lng=29.7654321').expect(400);
    await request(server).post('/api/workforce-users/41.1234567/location').send(reading).expect(400);
    const logs = [...logger.log.mock.calls, ...logger.warn.mock.calls].flat().join('\n');
    expect(logs).toContain('/api/workforce-users/7/location statusCode=200');
    expect(logs).toContain('/api/live/locations statusCode=200');
    expect(logs).toContain('/api/work-orders/8/nearby-staff statusCode=400');
    expect(logs).toContain('/api/workforce-users/:id/location statusCode=400');
    expect(logs).not.toContain('41.1234567');
    expect(logs).not.toContain('29.7654321');
  });
});
