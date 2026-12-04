import {  Injectable,Logger,OnModuleDestroy,OnModuleInit,} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisConnection implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisConnection.name);
  readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis(config.getOrThrow<string>('REDIS_URL'), {
      lazyConnect: true,
      enableOfflineQueue: false,
      connectTimeout: 1000,
      commandTimeout: 500,
      maxRetriesPerRequest: 0,
      autoResendUnfulfilledCommands: false,
      retryStrategy: () => 1000,
    });

    this.client.on('error', () => {
      if (this.client.status === 'ready') {
        this.logger.warn('Redis bağlantısında hata oluştu.');
      }
    });
    this.client.on('reconnecting', () => {
      if (!this.reconnecting)
        this.logger.warn('Redis bağlantısı yeniden deneniyor.');
      this.reconnecting = true;
    });
    this.client.on('ready', () => {
      this.reconnecting = false;
    });
  }

  private reconnecting = false;

  onModuleInit() {
    void this.client.connect().catch(() => undefined);
  }

  onModuleDestroy() {
    this.client.disconnect();
  }
}
