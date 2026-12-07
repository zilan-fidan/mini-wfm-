import type { Position } from './haversine.ts';

type Page<T> = { data: T[]; total: number };
type Worker = { id: number };
export type Target = { id: number; location: Position };
type WorkOrder = { id: number; location: Position | null };

export type ApiConfig = {
  baseUrl: URL;
  username: string;
  password: string;
};

export class SimulatorApi {
  private accessToken: string | undefined;

  private readonly config: ApiConfig;

  constructor(config: ApiConfig) {
    this.config = config;
  }

  async login(signal: AbortSignal) {
    if (this.accessToken) return;
    const { accessToken, user } = await this.request<{ accessToken: string; user: { role: string } }>(
      'auth/login',
      signal,
      { username: this.config.username, password: this.config.password },
    );
    if (!accessToken || user?.role !== 'ADMIN') throw new Error('Simülatör için admin hesabı gerekli');
    this.accessToken = accessToken;
  }

  async loadWorkers(count: number, signal: AbortSignal) {
    const workers = await this.list<Worker>('workforce-users', new URLSearchParams({ isActive: 'true' }), signal, count);
    return workers.map(({ id }) => id);
  }

  async loadTargets(signal: AbortSignal): Promise<Target[]> {
    const params = new URLSearchParams({ hasLocation: 'true', sortBy: 'createdAt', sortOrder: 'ASC' });
    for (const status of ['OPEN', 'ASSIGNED', 'IN_PROGRESS']) params.append('status', status);
    const orders = await this.list<WorkOrder>('work-orders', params, signal);
    return orders.flatMap(({ id, location }) => location ? [{ id, location }] : []);
  }

  async sendLocation(id: number, position: Position, recordedAt: string, signal: AbortSignal) {
    await this.request(`workforce-users/${id}/location`, signal, { ...position, recordedAt });
  }

  private async list<T extends { id: number }>(
    path: string,
    params: URLSearchParams,
    signal: AbortSignal,
    count = Infinity,
  ): Promise<T[]> {
    const items = new Map<number, T>();
    const limit = Math.min(count, 100);
    params.set('limit', String(limit));

    for (let page = 1; ; page++) {
      params.set('page', String(page));
      const { data, total } = await this.request<Page<T>>(`${path}?${params}`, signal);
      for (const item of data) items.set(item.id, item);
      if (!data.length || page * limit >= total || items.size >= count) {
        return Array.from(items.values()).slice(0, count);
      }
    }
  }

  private async request<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
    const url = new URL(path, this.config.baseUrl);
    const method = body ? 'POST' : 'GET';
    const token = this.accessToken;
    const response = await fetch(url, {
      method,
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      redirect: 'error',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) {
      if (response.status === 401 && token === this.accessToken) this.accessToken = undefined;
      await response.body?.cancel();
      throw new Error(`${method} ${url.pathname}: HTTP ${response.status}`);
    }
    return await response.json() as T;
  }
}
