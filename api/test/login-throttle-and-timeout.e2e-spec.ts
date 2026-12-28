import { Global, INestApplication, Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { of } from 'rxjs';
import request from 'supertest';
import { AuthModule } from '../src/auth/auth.module';
import { LOGIN_THROTTLE_LIMIT } from '../src/auth/login-throttle';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { RPC_TIMEOUT_MESSAGE, TimeoutClientTcp } from '../src/common/rpc/timeout-client-tcp';
import { WORKFORCE_SERVICE } from '../src/constants';

const env = {
  JWT_SECRET: 'e2e-secret-en-az-otuz-iki-karakter-uzunlukta',
  JWT_EXPIRES_IN: '1h',
};
const account = { id: 7, username: 'planlamaci', role: 'PLANNER', sessionVersion: 0, isActive: true };
const credentials = { username: 'planlamaci', password: 'gizli-parola' };

async function createApp(workforceClient: unknown, trustProxy?: string) {
  @Global()
  @Module({ providers: [{ provide: WORKFORCE_SERVICE, useValue: workforceClient }], exports: [WORKFORCE_SERVICE] })
  class WorkforceClientModule {}

  const module = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => env] }),
      WorkforceClientModule,
      AuthModule,
    ],
  }).compile();

  const app = module.createNestApplication<NestExpressApplication>();
  if (trustProxy) app.set('trust proxy', trustProxy);
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.init();
  return app;
}

describe('Login deneme sınırı (HTTP)', () => {
  let app: INestApplication;
  const send = jest.fn((pattern: string) =>
    of(pattern === 'validateCredentials' || pattern === 'findSessionAccount' ? account : null),
  );

  beforeEach(async () => {
    // Her test yeni uygulama açar: bellekteki sayaçlar sıfırdan başlar
    app = await createApp({ send }, 'loopback');
  });

  afterEach(() => app.close());

  const login = (ip: string) =>
    request(app.getHttpServer()).post('/api/auth/login').set('X-Forwarded-For', ip).send(credentials);

  it(`aynı IP'den ${LOGIN_THROTTLE_LIMIT} denemeden sonrakini 429 ile reddeder`, async () => {
    for (let attempt = 0; attempt < LOGIN_THROTTLE_LIMIT; attempt += 1) {
      await login('203.0.113.10').expect(200);
    }

    const response = await login('203.0.113.10').expect(429);
    expect(response.body).toEqual({
      statusCode: 429,
      message: 'Çok fazla giriş denemesi yapıldı. Lütfen bir dakika sonra tekrar deneyin.',
    });
  });

  it('vekil arkasında her istemci IP\'si ayrı sayılır', async () => {
    for (let attempt = 0; attempt < LOGIN_THROTTLE_LIMIT; attempt += 1) {
      await login('203.0.113.10').expect(200);
    }

    await login('203.0.113.10').expect(429);
    await login('203.0.113.20').expect(200);
  });

  it('sınır yalnızca login ucuna uygulanır', async () => {
    let token = '';
    for (let attempt = 0; attempt < LOGIN_THROTTLE_LIMIT; attempt += 1) {
      token = (await login('203.0.113.10').expect(200)).body.accessToken;
    }
    await login('203.0.113.10').expect(429);

    for (let attempt = 0; attempt < LOGIN_THROTTLE_LIMIT + 5; attempt += 1) {
      await request(app.getHttpServer()).get('/api/auth/me')
        .set('X-Forwarded-For', '203.0.113.10')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    }
  });
});

describe('Servis çağrısı süre sınırı (HTTP)', () => {
  let app: INestApplication;
  let server: Server;
  const sockets = new Set<Socket>();

  beforeAll(async () => {
    // Bağlantıyı kabul eden ama hiç yanıt vermeyen workforce-service
    server = createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    app = await createApp(new TimeoutClientTcp({ host: '127.0.0.1', port, timeoutMs: 200 }));
  });

  afterAll(async () => {
    await app.close();
    sockets.forEach((socket) => socket.destroy());
    await new Promise((resolve) => server.close(resolve));
  });

  it('yanıt gelmezse isteği askıda bırakmaz, 503 döndürür', async () => {
    const startedAt = Date.now();

    const response = await request(app.getHttpServer()).post('/api/auth/login').send(credentials).expect(503);

    expect(response.body).toEqual({ statusCode: 503, message: RPC_TIMEOUT_MESSAGE });
    expect(Date.now() - startedAt).toBeLessThan(2000);
  });
});
