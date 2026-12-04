import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { of } from 'rxjs';
import request from 'supertest';
import { WORKFORCE_SERVICE } from '../src/constants';
import { WorkOrdersController } from '../src/work-orders/work-orders.controller';

describe('İş emri haritası (HTTP)', () => {
  let app: INestApplication;
  const send = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [WorkOrdersController],
      providers: [{ provide: WORKFORCE_SERVICE, useValue: { send } }],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  beforeEach(() => send.mockReset());
  afterAll(() => app.close());

  it('Leaflet sırasındaki bbox ve filtreleri aktarır', async () => {
    const result = { items: [], truncated: false };
    send.mockReturnValue(of(result));
    await request(app.getHttpServer()).get('/api/work-orders/map')
      .query({ bbox: '29,40.97,29.05,40.99', status: 'OPEN', priority: 'HIGH', teamId: 2, overdue: true })
      .expect(200, result);
    expect(send).toHaveBeenCalledWith('findMapWorkOrders', {
      minLng: 29, minLat: 40.97, maxLng: 29.05, maxLat: 40.99,
      status: ['OPEN'], priority: ['HIGH'], teamId: [2], overdue: true,
    });
  });

  it.each([
    ['29.05,40.97,29,40.99', 'Geçersiz bbox'],
    ['29,40.97,30.05,40.99', 'Haritayı yakınlaştırın'],
  ])('%s için 400 döner', async (bbox, message) => {
    const response = await request(app.getHttpServer()).get('/api/work-orders/map').query({ bbox }).expect(400);
    expect(response.body.message).toBe(message);
    expect(send).not.toHaveBeenCalled();
  });
});
