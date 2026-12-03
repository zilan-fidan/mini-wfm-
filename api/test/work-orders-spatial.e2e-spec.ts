import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { of } from 'rxjs';
import request from 'supertest';
import { WORKFORCE_SERVICE } from '../src/constants';
import { WorkOrdersController } from '../src/work-orders/work-orders.controller';

describe('İş emri mekânsal HTTP uçları', () => {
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

  it('Leaflet bbox sırasını ve liste filtrelerini workforce-service’e aktarır', async () => {
    const result = { items: [], truncated: false };
    send.mockReturnValue(of(result));
    await request(app.getHttpServer())
      .get('/api/work-orders/map')
      .query({ bbox: '29,40.97,29.05,40.99', status: ['OPEN', 'ASSIGNED'], priority: 'HIGH', teamId: 2, overdue: true })
      .expect(200, result);
    expect(send).toHaveBeenCalledWith('findMapWorkOrders', {
      minLng: 29, minLat: 40.97, maxLng: 29.05, maxLat: 40.99,
      status: ['OPEN', 'ASSIGNED'], priority: ['HIGH'], teamId: [2], overdue: true,
    });
  });

  it.each(['29.05,40.97,29,40.99', '29,40.99,29.05,40.97', '29,,29.05,40.99', '29,40.97,181,40.99'])(
    'geçersiz bbox (%s) için 400 döner',
    async (bbox) => {
      await request(app.getHttpServer()).get('/api/work-orders/map').query({ bbox }).expect(400);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each(['29,40,30.01,41', '29,40,30,41.01'])('1° üzerindeki bbox (%s) için yakınlaştırma hatası döner', async (bbox) => {
    const response = await request(app.getHttpServer()).get('/api/work-orders/map').query({ bbox }).expect(400);
    expect(response.body.message).toBe('Haritayı yakınlaştırın');
  });

  it.each([[undefined, 5000], [2000, 2000], [50000, 50000]])(
    'nearby sorgusunda radius=%s için %s metre kullanır',
    async (radius, expectedRadius) => {
      send.mockReturnValue(of([]));
      await request(app.getHttpServer()).get('/api/work-orders/nearby')
        .query({ lat: 41.037, lng: 28.985, radius }).expect(200, []);
      expect(send).toHaveBeenCalledWith('findNearbyWorkOrders', { lat: 41.037, lng: 28.985, radius: expectedRadius });
    },
  );

  it.each(['lat=41&lng=29&radius=50001', 'lat=41&lng=29&radius=0', 'lat=41&lng=', 'lat=91&lng=29', 'lng=29'])(
    'geçersiz nearby parametreleri (%s) için 400 döner',
    async (query) => {
      await request(app.getHttpServer()).get(`/api/work-orders/nearby?${query}`).expect(400);
      expect(send).not.toHaveBeenCalled();
    },
  );
});
