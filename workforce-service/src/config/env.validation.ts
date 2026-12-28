import * as Joi from 'joi';
import { CronTime } from 'cron';
import type { LoggerOptions } from 'typeorm';
import { defaultDbLogging, parseDbLogging } from './db-logging';
import { loadHolidayCalendar, type HolidayCalendar } from '../shifts/calc/holiday-calendar';

// Doğrulanmış ayarların tipi: ConfigService<WorkforceEnv, true> ile tipli okunur
export type WorkforceEnv = {
  NODE_ENV: 'development' | 'production' | 'test';
  LISTEN_HOST: string;
  PORT: number;
  WORK_ORDER_ATTACHMENTS_DIR: string;
  REDIS_URL: string;
  DB_HOST: string;
  DB_PORT: number;
  DB_USERNAME: string;
  DB_PASSWORD: string;
  DB_DATABASE: string;
  DB_LOGGING: LoggerOptions;
  DB_SLOW_QUERY_MS: number;
  RABBITMQ_URL: string;
  RABBITMQ_QUEUE: string;
  RABBITMQ_PUBLISH_TIMEOUT_MS: number;
  OVERDUE_CHECK_CRON: string;
  DASHBOARD_SUMMARY_CRON: string;
  TIMESHEET_HOLIDAYS_JSON: HolidayCalendar;
};

function cronExpression(name: keyof WorkforceEnv, defaultExpression: string) {
  return Joi.string()
    .trim()
    .default(defaultExpression)
    .custom((value: string, helpers) => {
      try {
        new CronTime(value);
        return value;
      } catch (error) {
        return helpers.message({
          custom: `"${name}" geçerli bir cron ifadesi değil: ${(error as Error).message}`,
        });
      }
    });
}

export const envValidationSchema = Joi.object<WorkforceEnv>({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),

  // workforce-service'in dinlediği TCP portu
  REDIS_URL: Joi.string()
    .uri({ scheme: ['redis', 'rediss'] })
    .default('redis://127.0.0.1:6379'),

  // TCP dinleme adresi. Varsayılan yalnızca bu bilgisayar; Docker'da container ağı için 0.0.0.0 verilir
  LISTEN_HOST: Joi.string().hostname().default('127.0.0.1'),

  PORT: Joi.number().port().default(4001),

  WORK_ORDER_ATTACHMENTS_DIR: Joi.string().trim().default('./uploads/work-order-attachments'),

  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().port().default(5432),
  DB_USERNAME: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_DATABASE: Joi.string().required(),

  // SQL loglama düzeyi. Verilmezse NODE_ENV'e göre seçilir: development → "all",
  // production/test → "error,warn,migration,schema" (sorgu parametreleri kişisel veri içerebilir).
  DB_LOGGING: Joi.string()
    .allow('')
    .custom((value: string, helpers) => {
      try {
        return parseDbLogging(value);
      } catch (error) {
        return helpers.message({ custom: `"DB_LOGGING" geçersiz: ${(error as Error).message}` });
      }
    })
    .default((parent: { NODE_ENV: string }) => defaultDbLogging(parent.NODE_ENV)),

  // Bu süreyi (ms) aşan sorgular, sorgu logları kapalı olsa da uyarı olarak loglanır. 0 = kapalı.
  DB_SLOW_QUERY_MS: Joi.number().integer().min(0).max(600000).default(1000),

  // ör. amqp://<kullanıcı>:<parola>@localhost:5672 — RabbitMQ kapalı olsa da servis açılır (B23)
  RABBITMQ_URL: Joi.string()
    .uri({ scheme: ['amqp', 'amqps'] })
    .required(),
  // notification-service'teki RABBITMQ_QUEUE ile aynı olmalı
  RABBITMQ_QUEUE: Joi.string().default('notification_events'),
  // Olay yayını bu süreden uzun sürerse vazgeçilir ve hata loglanır
  RABBITMQ_PUBLISH_TIMEOUT_MS: Joi.number().integer().min(100).max(60000).default(3000),

  // Geciken iş emri kontrolünün aralığı (cron ifadesi). Geliştirmede "* * * * *" = her dakika.
  // Geçersiz ifade servisi açılışta durdurur; ilk tetiklenmede sessizce bozulmaz.
  OVERDUE_CHECK_CRON: cronExpression('OVERDUE_CHECK_CRON', '*/15 * * * *'),
  DASHBOARD_SUMMARY_CRON: cronExpression('DASHBOARD_SUMMARY_CRON', '*/5 * * * *'),
  TIMESHEET_HOLIDAYS_JSON: Joi.string()
    .trim()
    .custom((value: string, helpers) => {
      try {
        return loadHolidayCalendar(value);
      } catch (error) {
        return helpers.message({
          custom: `"TIMESHEET_HOLIDAYS_JSON" geçersiz: ${(error as Error).message}`,
        });
      }
    })
    .default(() => loadHolidayCalendar()),
});

export function validateEnv(config: Record<string, unknown>): WorkforceEnv {
  const { error, value } = envValidationSchema.validate(config, {
    abortEarly: false,   // tüm hataları tek seferde listele
    allowUnknown: true,  // PATH, HOME gibi sistem değişkenlerine izin ver
  });

  if (error) {
    const messages = error.details.map((d) => `  - ${d.message}`).join('\n');
    throw new Error(`Config validation error:\n${messages}`);
  }

  return value;
}
