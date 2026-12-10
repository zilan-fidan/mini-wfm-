import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RedisConnection } from './redis.connection';
import { RedisService } from './redis.service';

@Module({
  imports: [ConfigModule],
  providers: [RedisConnection, RedisService],
  exports: [RedisConnection, RedisService],
})
export class RedisModule {}
