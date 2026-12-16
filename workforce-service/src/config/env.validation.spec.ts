import { validateEnv } from './env.validation';

const validEnv = {
  DB_HOST: 'localhost',
  DB_PORT: '5433', // .env'den gelen değerler her zaman metindir
  DB_USERNAME: 'postgres',
  DB_PASSWORD: 'postgres',
  DB_DATABASE: 'mini_wfm',
  RABBITMQ_URL: 'amqp://wfm:wfm@localhost:5672',
};

describe('workforce-service validateEnv', () => {
  it('varsayılan olarak yalnızca bu bilgisayarı dinler; geçerli adres veya makine adı kabul eder', () => {
    expect(validateEnv(validEnv).LISTEN_HOST).toBe('127.0.0.1');
    expect(validateEnv({ ...validEnv, LISTEN_HOST: '0.0.0.0' }).LISTEN_HOST).toBe('0.0.0.0');
    expect(validateEnv({ ...validEnv, LISTEN_HOST: 'workforce-service' }).LISTEN_HOST).toBe('workforce-service');
    expect(() => validateEnv({ ...validEnv, LISTEN_HOST: 'http://0.0.0.0' })).toThrow('"LISTEN_HOST"');
  });

  it('geçerli ayarları kabul eder, portları sayıya çevirir ve varsayılanları doldurur', () => {
    const env = validateEnv(validEnv);

    expect(env.DB_PORT).toBe(5433);
    expect(env.PORT).toBe(4001);
    expect(env.NODE_ENV).toBe('development');
    expect(env.RABBITMQ_QUEUE).toBe('notification_events');
    expect(env.RABBITMQ_PUBLISH_TIMEOUT_MS).toBe(3000);
    expect(env.OVERDUE_CHECK_CRON).toBe('*/15 * * * *');
  });

  it('SQL loglamasını NODE_ENV\'e göre seçer, açık değeri ve yavaş sorgu sınırını uygular', () => {
    expect(validateEnv(validEnv).DB_LOGGING).toBe('all');
    expect(validateEnv({ ...validEnv, NODE_ENV: 'production' }).DB_LOGGING).toEqual(['error', 'warn', 'migration', 'schema']);
    expect(validateEnv({ ...validEnv, NODE_ENV: 'production', DB_LOGGING: 'all' }).DB_LOGGING).toBe('all');
    expect(validateEnv(validEnv).DB_SLOW_QUERY_MS).toBe(1000);
    expect(validateEnv({ ...validEnv, DB_SLOW_QUERY_MS: '0' }).DB_SLOW_QUERY_MS).toBe(0);
    expect(() => validateEnv({ ...validEnv, DB_LOGGING: 'eror' })).toThrow('"DB_LOGGING" geçersiz');
  });

  it('varsayılan yılları korur ve yapılandırmadan yeni bir yıl ekler', () => {
    expect(validateEnv(validEnv).TIMESHEET_HOLIDAYS_JSON.years).toEqual([2026, 2027]);

    const holiday = { date: '2028-01-01', name: 'Test tatili', halfDay: true };
    const env = validateEnv({
      ...validEnv,
      TIMESHEET_HOLIDAYS_JSON: JSON.stringify({ 2028: [holiday] }),
    });
    expect(env.TIMESHEET_HOLIDAYS_JSON.years).toEqual([2026, 2027, 2028]);
    expect(env.TIMESHEET_HOLIDAYS_JSON.holidays).toContainEqual(holiday);
  });

  it.each([
    '{',
    '[]',
    '{"2028":[]}',
    '{"2028":[{"date":"2028-02-30","name":"Test","halfDay":false}]}',
    '{"2028":[{"date":"2027-01-01","name":"Test","halfDay":false}]}',
    '{"2028":[{"date":"2028-01-01","name":"Test","halfDay":"false"}]}',
    '{"2028":[{"date":"2028-01-01","name":"Bir","halfDay":false},{"date":"2028-01-01","name":"İki","halfDay":true}]}',
  ])('geçersiz tatil takvimi açılışta reddedilir (%s)', (value) => {
    expect(() => validateEnv({ ...validEnv, TIMESHEET_HOLIDAYS_JSON: value })).toThrow('TIMESHEET_HOLIDAYS_JSON');
  });

  it('özet cron’u varsayılan olarak 5 dakikada bir çalışır', () => {
    expect(validateEnv(validEnv).DASHBOARD_SUMMARY_CRON).toBe('*/5 * * * *');
    expect(validateEnv({ ...validEnv, DASHBOARD_SUMMARY_CRON: '* * * * *' }).DASHBOARD_SUMMARY_CRON).toBe('* * * * *');
    expect(() => validateEnv({ ...validEnv, DASHBOARD_SUMMARY_CRON: '61 * * * *' })).toThrow('DASHBOARD_SUMMARY_CRON');
  });

  it('OVERDUE_CHECK_CRON geliştirmede her dakikaya düşürülebilir', () => {
    expect(validateEnv({ ...validEnv, OVERDUE_CHECK_CRON: '* * * * *' }).OVERDUE_CHECK_CRON).toBe('* * * * *');
  });

  it.each(['her 15 dakika', '61 * * * *', ''])('geçersiz OVERDUE_CHECK_CRON (%p) hata verir', (value) => {
    expect(() => validateEnv({ ...validEnv, OVERDUE_CHECK_CRON: value })).toThrow('OVERDUE_CHECK_CRON');
  });

  it('RABBITMQ_URL eksikse veya amqp adresi değilse hata verir', () => {
    const { RABBITMQ_URL: _removed, ...rest } = validEnv;

    expect(() => validateEnv(rest)).toThrow('"RABBITMQ_URL" is required');
    expect(() => validateEnv({ ...validEnv, RABBITMQ_URL: 'localhost' })).toThrow('"RABBITMQ_URL" must be a valid uri');
  });

  it('zorunlu bir değer eksikse hata verir ve değişkenin adını yazar', () => {
    const { DB_PASSWORD: _removed, ...withoutPassword } = validEnv;

    expect(() => validateEnv(withoutPassword)).toThrow('"DB_PASSWORD" is required');
  });

  it('port sayı değilse hata verir', () => {
    expect(() => validateEnv({ ...validEnv, PORT: 'abc' })).toThrow('"PORT" must be a number');
  });

  it('port aralık dışındaysa hata verir', () => {
    expect(() => validateEnv({ ...validEnv, DB_PORT: '70000' })).toThrow('"DB_PORT" must be a valid port');
  });

  it('tüm hatalı değerleri tek seferde listeler', () => {
    const { DB_HOST: _host, DB_PASSWORD: _password, ...rest } = validEnv;

    const run = () => validateEnv({ ...rest, PORT: 'abc', NODE_ENV: 'staging' });

    expect(run).toThrow('"DB_HOST" is required');
    expect(run).toThrow('"DB_PASSWORD" is required');
    expect(run).toThrow('"PORT" must be a number');
    expect(run).toThrow('"NODE_ENV" must be one of');
  });
});
