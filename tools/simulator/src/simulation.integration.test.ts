import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import { SimulatorApi } from './api.ts';
import { runSimulation } from './simulation.ts';

async function jsonBody(request: IncomingMessage) {
  let body = '';
  for await (const part of request) body += part;
  return JSON.parse(body);
}

it('kapalı API’yi bekler, tek gönderim hatasında devam eder ve oturum yeniler', async () => {
  const logs: string[] = [];
  const requests: { id: number; token: string | undefined; location: { lat: number; lng: number; recordedAt: string } }[] = [];
  const routes: URL[] = [];
  let logins = 0;
  const server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://localhost');
    routes.push(url);
    const send = (data: unknown, status = 200) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(data));
    };

    if (url.pathname === '/api/auth/login') {
      const login = await jsonBody(request);
      if (login.username !== 'tester' || login.password !== 'test-password') return send({}, 401);
      return send({ accessToken: `test-${++logins}`, user: { role: 'ADMIN' } });
    }
    if (url.pathname === '/api/workforce-users') {
      return send({ data: [{ id: 7 }, { id: 8 }], total: 2 });
    }
    if (url.pathname === '/api/work-orders') {
      const data = url.searchParams.get('page') === '1'
        ? Array.from({ length: 100 }, (_, index) => ({ id: index + 1, location: { lat: 41, lng: 29 } }))
        : [{ id: 101, location: { lat: 41.009, lng: 29 } }];
      return send({ data, total: 101 });
    }

    const id = Number(url.pathname.split('/').at(-2));
    const token = request.headers.authorization;
    const location = await jsonBody(request);
    requests.push({ id, token, location });
    const attempts = requests.filter((entry) => entry.id === id && entry.token === token).length;
    if (id === 8 && token === 'Bearer test-1' && attempts === 1) return send({}, 503);
    if (id === 8 && token === 'Bearer test-1' && attempts === 2) return send({}, 401);
    return send({ updated: true });
  });
  const listen = (port: number) => new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  await listen(0);
  const { port } = server.address() as AddressInfo;
  await close();

  const controller = new AbortController();
  const api = new SimulatorApi({
    baseUrl: new URL(`http://127.0.0.1:${port}/api/`), username: 'tester', password: 'test-password',
  });
  const running = runSimulation(api, { count: 2, intervalMs: 50, log: (line) => logs.push(line) }, controller.signal);
  try {
    await vi.waitFor(() => expect(logs.some((line) => line.includes('yeniden denenecek'))).toBe(true));
    await listen(port);
    await vi.waitFor(() => {
      expect(logs.some((line) => line.includes('Personel 8') && line.includes('503'))).toBe(true);
      expect(logs).toContain('Konum gönderimi: 1/2');
      expect(requests.filter(({ token }) => token === 'Bearer test-2').map(({ id }) => id))
        .toEqual(expect.arrayContaining([7, 8]));
    });
    const peopleUrl = routes.find(({ pathname }) => pathname === '/api/workforce-users')!;
    const ordersUrl = routes.find(({ pathname }) => pathname === '/api/work-orders')!;
    expect(peopleUrl.searchParams.get('isActive')).toBe('true');
    expect(peopleUrl.searchParams.get('limit')).toBe('2');
    expect(ordersUrl.searchParams.get('hasLocation')).toBe('true');
    expect(ordersUrl.searchParams.get('sortOrder')).toBe('asc');
    expect(ordersUrl.searchParams.getAll('status')).toEqual(['OPEN', 'ASSIGNED', 'IN_PROGRESS']);
    expect(routes.filter(({ pathname }) => pathname === '/api/work-orders').map((url) => url.searchParams.get('page')))
      .toEqual(['1', '2']);
    expect(requests.every(({ location }) => Number.isFinite(Date.parse(location.recordedAt)))).toBe(true);
  } finally {
    controller.abort();
    await running;
    server.closeAllConnections();
    if (server.listening) await close();
  }
});
