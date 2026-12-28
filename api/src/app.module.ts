import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ClientsModule } from '@nestjs/microservices';
import { CorrelationIdMiddleware } from './common/correlation/correlation-id.middleware';
import { CorrelationModule } from './common/correlation/correlation.module';
import { HttpLoggingInterceptor } from './common/correlation/http-logging.interceptor';
import { ApiEnv, validateEnv } from './config/env.validation';
import { NOTIFICATION_SERVICE, WORKFORCE_SERVICE } from './constants';
import { NotificationsModule } from './notifications/notifications.module';
import { HealthController } from './health/health.controller';
import { TeamsModule } from './teams/teams.module';
import { WorkforceUsersModule } from './workforce-users/workforce-users.module';
import { AccountsModule } from './accounts/accounts.module';
import { AuthModule } from './auth/auth.module';
import { StockModule } from './stock/stock.module';
import { InventoryGraphModule } from './inventory-graph/inventory-graph.module';
import { InventoryModule } from './inventory/inventory.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { LeavesModule } from './leaves/leaves.module';
import { ShiftsModule } from './shifts/shifts.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';
import { ReportsModule } from './reports/reports.module';
import { DashboardSummaryModule } from './dashboard/dashboard-summary.module';
import { RedisModule } from './common/redis/redis.module';
import { TimeoutClientTcp, type TimeoutTcpOptions } from './common/rpc/timeout-client-tcp';
import { GeoModule } from './geo/geo.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    CorrelationModule,
    RedisModule,
    DashboardSummaryModule,
    GeoModule,
    ShiftsModule,
    LeavesModule,
    InventoryModule,
    VehiclesModule,
    InventoryGraphModule,
    StockModule,
    WorkOrdersModule,

    // workforce-service ve notification-service istemcileri bir kez, ayardan kurulur; isGlobal ile tüm modüllerde kullanılır.
    // TimeoutClientTcp her send() çağrısına RPC_TIMEOUT_MS süre sınırı ekler.
    ClientsModule.registerAsync({
      isGlobal: true,
      clients: [
        {
          name: WORKFORCE_SERVICE,
          inject: [ConfigService],
          useFactory: (config: ConfigService<ApiEnv, true>) => ({
            customClass: TimeoutClientTcp,
            options: {
              host: config.get('WORKFORCE_SERVICE_HOST', { infer: true }),
              port: config.get('WORKFORCE_SERVICE_PORT', { infer: true }),
              timeoutMs: config.get('RPC_TIMEOUT_MS', { infer: true }),
            } satisfies TimeoutTcpOptions,
          }),
        },
        {
          name: NOTIFICATION_SERVICE,
          inject: [ConfigService],
          useFactory: (config: ConfigService<ApiEnv, true>) => ({
            customClass: TimeoutClientTcp,
            options: {
              host: config.get('NOTIFICATION_SERVICE_HOST', { infer: true }),
              port: config.get('NOTIFICATION_SERVICE_PORT', { infer: true }),
              timeoutMs: config.get('RPC_TIMEOUT_MS', { infer: true }),
            } satisfies TimeoutTcpOptions,
          }),
        },
      ],
    }),

    TeamsModule,
    WorkforceUsersModule,
    AccountsModule,
    AuthModule,
    NotificationsModule,
    ReportsModule,
  ],
  controllers: [HealthController],
  // APP_INTERCEPTOR: global interceptor DI ile kurulur (useGlobalInterceptors(new ...) servisi inject edemez)
  providers: [{ provide: APP_INTERCEPTOR, useClass: HttpLoggingInterceptor }],
})
export class AppModule implements NestModule {
  // '{*path}': Nest 12 wildcard yazımı; süslü parantez kök yol dahil tüm yolları kapsar
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationIdMiddleware).forRoutes('{*path}');
  }
}
