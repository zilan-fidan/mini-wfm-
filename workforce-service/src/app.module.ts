import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { SnakeNamingStrategy } from 'typeorm-naming-strategies';
import { HealthController } from './health/health.controller';
import { TeamsModule } from './teams/teams.module';
import { WorkforceUsersModule } from './workforce-users/workforce-users.module';
import { WorkforceEnv, validateEnv } from './config/env.validation';
import { CorrelationModule } from './common/correlation/correlation.module';
import { RpcLoggingInterceptor } from './common/correlation/rpc-logging.interceptor';
import { AccountsModule } from './account/accounts.module';
import { ShiftsModule } from './shifts/shifts.module';
import { InventoryModule } from './inventory/inventory.module';
import { VehiclesModule } from './vehicles/vehicles.module';
import { LeavesModule } from './leaves/leaves.module';
import { WorkOrdersModule } from './work-orders/work-orders.module';
import { ReportsModule } from './reports/reports.module';
import { DashboardSummaryModule } from './dashboard/dashboard-summary.module';
import { RedisModule } from './common/redis/redis.module';

import { LocationQueryLogger } from './common/geo/location-query.logger';

@Module({
  imports: [
   ConfigModule.forRoot({
  isGlobal: true,
  validate: validateEnv,
}),
    CorrelationModule,
    RedisModule,
    DashboardSummaryModule,
    // Zamanlanmış işler (SchedulerRegistry); geciken iş emri kontrolü WorkOrdersModule'de kaydedilir
    ScheduleModule.forRoot(),
    AccountsModule,
    ShiftsModule,
    LeavesModule,
    InventoryModule,
    VehiclesModule,
    WorkOrdersModule,
    ReportsModule,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<WorkforceEnv, true>) => ({
        type: 'postgres',

        // Değerler şemadan geçmiştir: DB_PORT zaten sayıdır
        host: configService.get('DB_HOST', { infer: true }),
        port: configService.get('DB_PORT', { infer: true }),

        username: configService.get('DB_USERNAME', { infer: true }),
        password: configService.get('DB_PASSWORD', { infer: true }),
        database: configService.get('DB_DATABASE', { infer: true }),

        autoLoadEntities: true,

        installExtensions: false,
        synchronize: false,

        namingStrategy: new SnakeNamingStrategy(),
        // Logger kendi ayarına göre filtreler; ikisi aynı değeri almalı (bkz. DB_LOGGING)
        logging: configService.get('DB_LOGGING', { infer: true }),
        logger: new LocationQueryLogger(configService.get('DB_LOGGING', { infer: true })),
        // Yavaş sorgular, sorgu logları kapalıyken de yazılır; 0 verilirse kapanır
        maxQueryExecutionTime: configService.get('DB_SLOW_QUERY_MS', { infer: true }) || undefined,
        migrations: [__dirname + '/migrations/*{.ts,.js}'],

        migrationsRun: true,
      }),
    }),

    TeamsModule,
    WorkforceUsersModule,
  ],


  controllers: [HealthController],
  // APP_INTERCEPTOR: interceptor DI ile kurulur, CorrelationContextService inject edilebilir
  providers: [{ provide: APP_INTERCEPTOR, useClass: RpcLoggingInterceptor }],
})
export class AppModule {}
