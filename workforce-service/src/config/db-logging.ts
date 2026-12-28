import type { LoggerOptions } from 'typeorm';

const LOG_LEVELS = ['query', 'schema', 'error', 'warn', 'info', 'log', 'migration'] as const;
type LogLevel = (typeof LOG_LEVELS)[number];

// Geliştirmede her sorgu görünür. Üretim ve testte sorgu metinleri ve parametreleri (kişisel veri
// içerebilir) loglanmaz; yalnızca hata, uyarı ve migration kayıtları yazılır.
// TypeORM'da "migration" düzeyi yalnızca başarısız migration'ı yazar; "X executed successfully" ve
// "No migrations are pending" gibi durum mesajları "schema" düzeyindedir (SQL içermez).
export function defaultDbLogging(nodeEnv: string): LoggerOptions {
  return nodeEnv === 'development' ? 'all' : ['error', 'warn', 'migration', 'schema'];
}

// DB_LOGGING değerini TypeORM biçimine çevirir: "all", "true", "false" veya virgülle ayrılmış düzeyler
// (ör. "error,warn,migration"). Bilinmeyen bir düzey hata verir; yazım hatası sessizce yutulmaz.
export function parseDbLogging(value: string): LoggerOptions {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'all') return 'all';
  if (normalized === 'true') return true;
  if (normalized === 'false' || normalized === '') return false;

  const levels = normalized.split(',').map((level) => level.trim()).filter(Boolean);
  const unknown = levels.filter((level) => !(LOG_LEVELS as readonly string[]).includes(level));
  if (unknown.length) {
    throw new Error(`bilinmeyen düzey: ${unknown.join(', ')} (geçerli: all, true, false, ${LOG_LEVELS.join(', ')})`);
  }
  return [...new Set(levels)] as LogLevel[];
}
