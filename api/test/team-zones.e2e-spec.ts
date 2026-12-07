import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { of, throwError } from 'rxjs';
import request from 'supertest';
import { ZonesController } from '../src/teams/zones.controller';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { WORKFORCE_SERVICE } from '../src/constants';

describe('Ekip bölgeleri (HTTP)', () => {
  let app: INestApplication;
  const send = jest.fn();
  const area = {
    type: 'Polygon',
    coordinates: [[[29, 41], [29.02, 41], [29.02, 41.02], [29, 41.02], [29, 41]]],
  };
  const zone = { id: 1, teamId: 7, area };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ZonesController],
      providers: [{ provide: WORKFORCE_SERVICE, useValue: { send } }],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  beforeEach(() => send.mockReset());
  afterAll(() => app.close());

  it('GeoJSON konumlarını [lng, lat] sırasıyla aktarır ve döndürür', async () => {
    send.mockReturnValue(of(zone));
    await request(app.getHttpServer()).put('/api/teams/7/zone').send(area).expect(200, zone);
    expect(send).toHaveBeenCalledWith('putTeamZone', { teamId: 7, area });
  });

  it('bölgeyi okur, listeler ve siler', async () => {
    send.mockReturnValueOnce(of(zone)).mockReturnValueOnce(of([zone])).mockReturnValueOnce(of(true));
    const server = app.getHttpServer();
    await request(server).get('/api/teams/7/zone').expect(200, zone);
    await request(server).get('/api/zones').expect(200, [zone]);
    await request(server).delete('/api/teams/7/zone').expect(204, '');
    expect(send.mock.calls).toEqual([
      ['findTeamZone', 7], ['findAllZones', {}], ['removeTeamZone', 7],
    ]);
  });

  it.each([
    [400, 'Poligon geometrisi geçersiz'],
    [409, 'Bölge, Saha A ekibinin bölgesiyle çakışıyor'],
  ])('servisteki %i hatasını HTTP yanıtına taşır', async (statusCode, message) => {
    const error = { statusCode, message };
    send.mockReturnValue(throwError(() => error));
    await request(app.getHttpServer()).put('/api/teams/7/zone').send(area).expect(statusCode, error);
  });
});
