import { defaultDbLogging, parseDbLogging } from './db-logging';

describe('SQL loglama ayarı', () => {
  it('geliştirmede tüm sorguları, diğer ortamlarda yalnızca hata, uyarı ve migration kayıtlarını açar', () => {
    expect(defaultDbLogging('development')).toBe('all');
    expect(defaultDbLogging('production')).toEqual(['error', 'warn', 'migration', 'schema']);
    expect(defaultDbLogging('test')).toEqual(['error', 'warn', 'migration', 'schema']);
  });

  it.each([
    ['all', 'all'],
    ['ALL', 'all'],
    ['true', true],
    ['false', false],
    ['', false],
    ['error, warn ,migration', ['error', 'warn', 'migration']],
    ['error,error', ['error']],
  ])('"%s" değerini çevirir', (value, expected) => {
    expect(parseDbLogging(value)).toEqual(expected);
  });

  it('bilinmeyen düzeyi adıyla birlikte reddeder', () => {
    expect(() => parseDbLogging('error,eror')).toThrow('bilinmeyen düzey: eror');
  });
});
