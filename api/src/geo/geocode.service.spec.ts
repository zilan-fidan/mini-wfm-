import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RedisService } from '../common/redis/redis.service';
import { GeocodeService, normalizeGeocodeQuery } from './geocode.service';
import { NominatimClient } from './nominatim.client';

describe('Adres sorgusu normalizasyonu', () => {
  it.each([
    [' Bağdat Caddesi No:5 ', 'bağdat caddesi no:5'],
    ['İSTİKLAL CADDESİ', 'istiklal caddesi'],
    ['KIRIKKALE', 'kırıkkale'],
    ['  İstiklal   Caddesi  ', 'istiklal caddesi'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeGeocodeQuery(input)).toBe(expected);
  });
});

describe('GeocodeService', () => {
  const results = [
    { label: 'İstiklal Caddesi', location: { lat: 41.034, lng: 28.977 } },
  ];
  const key = 'geo:geocode:v1:istiklal caddesi';
  const entries = new Map<string, string>();
  const redis = {
    get: jest.fn(async (name: string) => entries.get(name) ?? null),
    set: jest.fn(async (name: string, value: string, _ttl: number) => {
      entries.set(name, value);
    }),
    del: jest.fn(),
  } satisfies Record<keyof RedisService, jest.Mock>;
  const nominatim = { search: jest.fn(async () => results) } satisfies Record<
    keyof NominatimClient,
    jest.Mock
  >;
  let service: GeocodeService;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      providers: [
        GeocodeService,
        { provide: RedisService, useValue: redis },
        { provide: NominatimClient, useValue: nominatim },
      ],
    }).compile();
    service = module.get(GeocodeService);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    entries.clear();
  });

  it('önbellek isabetinde sağlayıcıya gitmez', async () => {
    entries.set(key, JSON.stringify(results));
    await expect(service.search('İSTİKLAL CADDESİ')).resolves.toEqual({
      results,
      source: 'cache',
    });
    expect(nominatim.search).not.toHaveBeenCalled();
  });

  it('ilk aramayı 30 gün saklar ve eşdeğer sorguyu önbellekten döndürür', async () => {
    await expect(service.search('İSTİKLAL CADDESİ')).resolves.toEqual({
      results,
      source: 'provider',
    });
    expect(redis.set).toHaveBeenCalledWith(
      key,
      JSON.stringify(results),
      2592000,
    );
    await expect(service.search(' İstiklal   Caddesi ')).resolves.toEqual({
      results,
      source: 'cache',
    });
    expect(nominatim.search).toHaveBeenCalledTimes(1);
  });

  it('boş sonucu 1 gün saklar ve sonraki istekte kullanır', async () => {
    nominatim.search.mockResolvedValueOnce([]);
    await expect(service.search('İSTİKLAL CADDESİ')).resolves.toEqual({
      results: [],
      source: 'provider',
    });
    expect(redis.set).toHaveBeenCalledWith(key, '[]', 86400);
    await expect(service.search('İstiklal Caddesi')).resolves.toEqual({
      results: [],
      source: 'cache',
    });
    expect(nominatim.search).toHaveBeenCalledTimes(1);
  });

  it('Redis okuma ve yazma hatalarında sağlayıcı sonucunu döndürür', async () => {
    redis.get.mockRejectedValueOnce(new Error('Redis down'));
    redis.set.mockRejectedValueOnce(new Error('Redis down'));
    await expect(service.search('İSTİKLAL CADDESİ')).resolves.toEqual({
      results,
      source: 'provider',
    });
  });

  it('sağlayıcı hatasında önbelleğe yazmaz', async () => {
    nominatim.search.mockRejectedValueOnce(new ServiceUnavailableException());
    await expect(service.search('İSTİKLAL CADDESİ')).rejects.toMatchObject({
      status: 503,
    });
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('eşzamanlı eşdeğer sorgular için tek sağlayıcı isteği gönderir', async () => {
    await Promise.all([
      service.search('İSTİKLAL CADDESİ'),
      service.search('İstiklal Caddesi'),
    ]);
    expect(nominatim.search).toHaveBeenCalledTimes(1);
  });
});
