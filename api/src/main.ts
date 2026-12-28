import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientProxy } from '@nestjs/microservices';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { CorrelationContextService } from './common/correlation/correlation-context.service';
import { createCorrelationDispatchHook } from './common/correlation/correlation-dispatch.hook';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ApiEnv } from './config/env.validation';
import { NOTIFICATION_SERVICE, WORKFORCE_SERVICE } from './constants';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get<ConfigService<ApiEnv, true>>(ConfigService);

  // Güvenlik başlıkları (CSP, nosniff, X-Frame-Options vb.); Swagger arayüzü bu CSP ile çalışır.
  // Uygulama düz HTTP ile sunuluyor (TLS yok): upgrade-insecure-requests, ağ IP'siyle açılan Swagger'ın
  // betiklerini https'e çevirip bozar. HSTS ise TLS'i sonlandıran katmanın (ör. nginx) işidir.
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
      strictTransportSecurity: false,
    }),
  );

  // nginx arkasında istemci IP'si X-Forwarded-For'dan okunsun; login deneme sınırı bu IP'yi sayar
  const trustProxy = configService.get('TRUST_PROXY', { infer: true });
  if (trustProxy !== undefined) app.set('trust proxy', trustProxy);

  // Servislere giden her mesaja correlation id tek yerden eklenir; controller'lar değişmez
  const dispatchHook = createCorrelationDispatchHook(app.get(CorrelationContextService));
  app.get<ClientProxy>(WORKFORCE_SERVICE).setOnDispatchHook(dispatchHook);
  app.get<ClientProxy>(NOTIFICATION_SERVICE).setOnDispatchHook(dispatchHook);

  app.setGlobalPrefix('api');
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
  .setTitle('Mini WFM API')
  .setVersion('1.0')
  .addBearerAuth(
    {
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description: 'Login işleminden aldığınız accessToken değerini girin.',
    },
    'access-token',
  )
  .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  await app.listen(configService.get('PORT', { infer: true }));
}
void bootstrap();