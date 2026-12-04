import { Injectable } from '@nestjs/common';
import { RedisConnection } from './redis.connection';

@Injectable()
export class RedisService {
  constructor(private readonly connection: RedisConnection) {}

  get(key: string): Promise<string | null> {
    return this.connection.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
      throw new RangeError('Redis TTL pozitif bir tam sayı olmalıdır.');
    }
    await this.connection.client.set(key, value, 'EX', ttlSeconds);
  }

  async del(key: string): Promise<void> {
    await this.connection.client.del(key);
  }
}
