import * as Joi from 'joi';

// Doğrulanmış ortam değişkenlerinin tipleri
export type ApiEnv = {
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  REDIS_URL: string;
  NOMINATIM_BASE_URL?: string;
  WORKFORCE_SERVICE_HOST: string;
  WORKFORCE_SERVICE_PORT: number;
  NOTIFICATION_SERVICE_HOST: string;
  NOTIFICATION_SERVICE_PORT: number;
  GRAPH_SERVICE_HOST: string;
  GRAPH_SERVICE_PORT: number;
  JWT_SECRET: string;
  JWT_EXPIRES_IN: string;
  RPC_TIMEOUT_MS: number;
  TRUST_PROXY?: string | number;
};

export const envValidationSchema = Joi.object<ApiEnv>({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),

  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .default('redis://127.0.0.1:6379'),

  NOMINATIM_BASE_URL: Joi.string().uri({ scheme: ['http', 'https'] }),

  PORT: Joi.number().port().default(3000),

  WORKFORCE_SERVICE_HOST: Joi.string()
    .hostname()
    .required(),

  WORKFORCE_SERVICE_PORT: Joi.number()
    .port()
    .required(),

  // Bildirim okuma: api doğrudan notification-service'e TCP ile bağlanır
  NOTIFICATION_SERVICE_HOST: Joi.string()
    .hostname()
    .required(),

  NOTIFICATION_SERVICE_PORT: Joi.number()
    .port()
    .required(),

  GRAPH_SERVICE_HOST: Joi.string().hostname().default('localhost'),
  GRAPH_SERVICE_PORT: Joi.number().port().default(4003),

  // workforce-service ve notification-service çağrılarının en uzun bekleme süresi
  RPC_TIMEOUT_MS: Joi.number().integer().min(100).max(120000).default(10000),

  // api bir ters vekil (nginx) arkasındaysa istemci IP'si X-Forwarded-For'dan okunur.
  // Express "trust proxy" değeri: hop sayısı (ör. 1) veya adres listesi (ör. "loopback, uniquelocal").
  // Boş bırakılırsa başlığa güvenilmez; giriş deneme sınırı bağlantının IP'sine göre sayılır.
  TRUST_PROXY: Joi.alternatives().try(
    Joi.number().integer().min(0).max(10),
    Joi.string().trim().pattern(/^[a-z0-9.:/, ]+$/i),
  ),

  // JWT imzalama anahtarı
  JWT_SECRET: Joi.string()
    .min(32)
    .required(),

  // JWT geçerlilik süresi
  JWT_EXPIRES_IN: Joi.string()
    .valid('15m', '30m', '1h', '2h', '12h', '1d')
    .default('1h'),
});

export function validateEnv(config: Record<string, unknown>): ApiEnv {
  const { error, value } = envValidationSchema.validate(config, {
    abortEarly: false,
    allowUnknown: true,
  });

  if (error) {
    const messages = error.details
      .map((d) => `  - ${d.message}`)
      .join('\n');

    throw new Error(`Config validation error:\n${messages}`);
  }

  return value;
}
