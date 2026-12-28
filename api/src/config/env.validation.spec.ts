import { validateEnv } from './env.validation';

const validEnv = {
  WORKFORCE_SERVICE_HOST: 'localhost',
  WORKFORCE_SERVICE_PORT: '4001', // .env'den gelen değerler her zaman metindir
  NOTIFICATION_SERVICE_HOST: 'localhost',
  NOTIFICATION_SERVICE_PORT: '4002',
  JWT_SECRET: 'test-secret-en-az-otuz-iki-karakter-uzunlukta',
};

describe('api validateEnv', () => {
  it('geçerli ayarları kabul eder, portları sayıya çevirir ve varsayılanları doldurur', () => {
    const env = validateEnv(validEnv);

    expect(env.WORKFORCE_SERVICE_PORT).toBe(4001);
    expect(env.NOTIFICATION_SERVICE_PORT).toBe(4002);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
  });

  it('servis çağrısı süre sınırı varsayılan 10 saniyedir ve aralık dışı değeri reddeder', () => {
    expect(validateEnv(validEnv).RPC_TIMEOUT_MS).toBe(10000);
    expect(validateEnv({ ...validEnv, RPC_TIMEOUT_MS: '2500' }).RPC_TIMEOUT_MS).toBe(2500);
    expect(() => validateEnv({ ...validEnv, RPC_TIMEOUT_MS: '50' })).toThrow('"RPC_TIMEOUT_MS"');
  });

  it('TRUST_PROXY verilmezse vekile güvenilmez; hop sayısı veya adres listesi kabul edilir', () => {
    expect(validateEnv(validEnv).TRUST_PROXY).toBeUndefined();
    expect(validateEnv({ ...validEnv, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(validateEnv({ ...validEnv, TRUST_PROXY: 'loopback, uniquelocal' }).TRUST_PROXY).toBe('loopback, uniquelocal');
    expect(() => validateEnv({ ...validEnv, TRUST_PROXY: 'a;b' })).toThrow('"TRUST_PROXY"');
  });

  it('workforce-service adresi eksikse hata verir ve değişkenin adını yazar', () => {
    const { WORKFORCE_SERVICE_HOST: _removed, ...rest } = validEnv;

    expect(() => validateEnv(rest)).toThrow('"WORKFORCE_SERVICE_HOST" is required');
  });

  it('port sayı değilse hata verir', () => {
    expect(() => validateEnv({ ...validEnv, PORT: 'abc' })).toThrow('"PORT" must be a number');
  });

  it('tüm hatalı değerleri tek seferde listeler', () => {
    const run = () => validateEnv({ PORT: 'abc', WORKFORCE_SERVICE_PORT: 'xyz' });

    expect(run).toThrow('"PORT" must be a number');
    expect(run).toThrow('"WORKFORCE_SERVICE_HOST" is required');
    expect(run).toThrow('"WORKFORCE_SERVICE_PORT" must be a number');
  });
});
