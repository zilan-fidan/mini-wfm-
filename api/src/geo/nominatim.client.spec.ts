import { ConfigService } from '@nestjs/config';
import type { ApiEnv } from '../config/env.validation';
import { NominatimClient } from './nominatim.client';

describe('NominatimClient', () => {
  const config = new ConfigService<ApiEnv>({
    NOMINATIM_BASE_URL: 'http://nominatim.test/',
  });
  let client: NominatimClient;
  let fetchMock: jest.SpiedFunction<typeof fetch>;

  beforeEach(() => {
    client = new NominatimClient(config);
    fetchMock = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        Response.json([
          { display_name: 'Taksim', lat: '41.037', lon: '28.985' },
        ]),
      );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('Türkiye filtresi ve beş sonuç sınırı gönderir, koordinatları sayıya dönüştürür', async () => {
    await expect(client.search('Taksim')).resolves.toEqual([
      { label: 'Taksim', location: { lat: 41.037, lng: 28.985 } },
    ]);
    const [url, options] = fetchMock.mock.calls[0];
    expect(Object.fromEntries((url as URL).searchParams)).toEqual({
      q: 'Taksim',
      countrycodes: 'tr',
      limit: '5',
      format: 'jsonv2',
    });
    expect(options?.headers).toMatchObject({
      'User-Agent': expect.stringContaining('Mini-WFM'),
    });
  });

  it('HTTP hatasını 503 olarak döndürür', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 502 }));
    await expect(client.search('Taksim')).rejects.toMatchObject({
      status: 503,
    });
  });

  it('5 saniyelik iptal sinyali kullanır ve zaman aşımında 503 döndürür', async () => {
    const signal = AbortSignal.abort(
      new DOMException('Timeout', 'TimeoutError'),
    );
    const timeout = jest.spyOn(AbortSignal, 'timeout').mockReturnValue(signal);
    fetchMock.mockImplementationOnce(async (_input, options) => {
      options?.signal?.throwIfAborted();
      throw new Error('Beklenen iptal sinyali yok');
    });
    await expect(client.search('Taksim')).rejects.toMatchObject({
      status: 503,
    });
    expect(timeout).toHaveBeenCalledWith(5000);
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(signal);
  });

  it('eşzamanlı aramalarda istek başlangıçlarını bir saniye ayırır', async () => {
    jest.useFakeTimers();
    const startedAt: number[] = [];
    fetchMock.mockImplementation(async () => {
      startedAt.push(performance.now());
      return Response.json([]);
    });
    const pending = Promise.all(
      ['Taksim', 'Kadıköy', 'Beşiktaş'].map((query) => client.search(query)),
    );
    await jest.advanceTimersByTimeAsync(999);
    expect(startedAt).toEqual([0]);
    await jest.advanceTimersByTimeAsync(1001);
    await pending;
    expect(startedAt).toEqual([0, 1000, 2000]);
  });
});
