import { Controller, Get, Inject } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { firstValueFrom } from 'rxjs';
import { WORKFORCE_SERVICE } from '../constants';
import { RedisConnection } from '../common/redis/redis.connection';
import { Public } from '../auth/decorators/public.decorator';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    @Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy,
    private readonly redis: RedisConnection,
  ) {}
  @Public()
  @Get()
  @ApiOperation({ summary: 'workforce-service ve Redis sağlık kontrolü' })
  async ping() {
    const workforce = await firstValueFrom(this.client.send<string>({ cmd: 'health' }, {}));
    return { workforce, redis: this.redis.client.status === 'ready' ? 'up' : 'down' };
  }

  // GEÇİCİ: sonra silinecek
  @Get('debug-404')
  debug() {
    return firstValueFrom(this.client.send({ cmd: 'debug.not-found' }, {}));
  }
}