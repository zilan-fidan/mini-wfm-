import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { CorrelationModule } from '../common/correlation/correlation.module';
import { ApiEnv } from '../config/env.validation';
import { LOGIN_THROTTLE, LOGIN_THROTTLE_LIMIT, LOGIN_THROTTLE_TTL_MS } from './login-throttle';

@Module({
  imports: [
    CorrelationModule,

    // Yalnızca login ucunda ThrottlerGuard ile kullanılır (global guard değildir).
    // Sayaçlar bellekte tutulur; api birden fazla kopya çalışırsa her kopya ayrı sayar.
    ThrottlerModule.forRoot({
      throttlers: [{ name: LOGIN_THROTTLE, ttl: LOGIN_THROTTLE_TTL_MS, limit: LOGIN_THROTTLE_LIMIT }],
      errorMessage: 'Çok fazla giriş denemesi yapıldı. Lütfen bir dakika sonra tekrar deneyin.',
    }),

    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<ApiEnv, true>) => ({
        secret: config.get('JWT_SECRET', { infer: true }),
      }),
    }),
  ],

  controllers: [AuthController],

  providers: [
    AuthService,
    // 1. Önce JWT doğrulanır
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },

    // 2. Ardından rol kontrol edilir
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AuthModule {}

