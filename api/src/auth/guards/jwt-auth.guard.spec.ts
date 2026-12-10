
import {
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';

import { JwtAuthGuard } from './jwt-auth.guard';
import { CorrelationContextService } from '../../common/correlation/correlation-context.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;

  // Gerçek servisler yerine mock kullanıyoruz
  const jwtService = {
    verifyAsync: jest.fn(),
  };

  const workforceClient = { send: jest.fn() };

  const reflector = {
    getAllAndOverride: jest.fn(),
  };

  const correlationContext = {
    setActor: jest.fn(),
  };

  // HTTP Request nesnesinin taklidi
  const request: {
    headers: { authorization?: string };
    user?: {
      id: number;
      username: string;
      role: string;
    };
  } = {
    headers: {},
  };

  // Her çağrıda aynı referansları kullan
  const mockHandler = jest.fn();

  class TestController {}

  // ExecutionContext nesnesinin taklidi
  const context = {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
    getHandler: () => mockHandler,
    getClass: () => TestController,
  } as unknown as ExecutionContext;

  beforeEach(() => {
    jest.resetAllMocks();

    // Her test öncesi request temizlenir
    request.headers = {};
    delete request.user;

    // Varsayılan olarak endpoint korumalıdır
    reflector.getAllAndOverride.mockReturnValue(false);
    workforceClient.send.mockReturnValue(of({
      id: 1, username: 'admin', role: 'ADMIN', isActive: true, sessionVersion: 0,
    }));

    guard = new JwtAuthGuard(
      jwtService as unknown as JwtService,
      reflector as unknown as Reflector,
      correlationContext as unknown as CorrelationContextService,
      workforceClient as unknown as ClientProxy,
    );
  });

  // TEST 1
  it('Token yoksa 401 dönmeli', async () => {
    await expect(
      guard.canActivate(context),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  // TEST 2
  it('Bearer formatı yanlışsa 401 dönmeli', async () => {
    request.headers.authorization = 'Basic abc123';

    await expect(
      guard.canActivate(context),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  // TEST 3
  it('Bozuk token varsa 401 dönmeli', async () => {
    request.headers.authorization = 'Bearer bozuk-token';

    jwtService.verifyAsync.mockRejectedValue(
      new Error('invalid signature'),
    );

    await expect(
      guard.canActivate(context),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  // TEST 4
  it('Süresi dolmuş token varsa 401 dönmeli', async () => {
    request.headers.authorization = 'Bearer eski-token';

    jwtService.verifyAsync.mockRejectedValue(
      new Error('jwt expired'),
    );

    await expect(
      guard.canActivate(context),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  // TEST 5
  it('Geçerli token varsa isteğe izin vermeli', async () => {
    const payload = {
      id: 1,
      username: 'admin',
      role: 'ADMIN' as const,
    };

    request.headers.authorization = 'Bearer gecerli-token';

    jwtService.verifyAsync.mockResolvedValue(payload);

    await expect(
      guard.canActivate(context),
    ).resolves.toBe(true);

    expect(request.user).toEqual(payload);

    expect(jwtService.verifyAsync).toHaveBeenCalledWith(
      'gecerli-token',
    );
  });

  // TEST 6
  it('Geçerli token actor bilgisini kaydetmeli', async () => {
    const payload = {
      id: 1,
      username: 'admin',
      role: 'ADMIN' as const,
    };

    request.headers.authorization = 'Bearer gecerli-token';

    jwtService.verifyAsync.mockResolvedValue(payload);

    await guard.canActivate(context);

    expect(correlationContext.setActor).toHaveBeenCalledWith({
      id: 1,
      username: 'admin',
      role: 'ADMIN',
    });
  });

  it.each([null, { isActive: false, sessionVersion: 0 }, { isActive: true, sessionVersion: 1 }])(
    'hesap yoksa, pasifse veya oturum sürümü değişmişse tokenı reddeder: %j',
    async (account) => {
      request.headers.authorization = 'Bearer token';
      jwtService.verifyAsync.mockResolvedValue({ id: 1, sessionVersion: 0 });
      workforceClient.send.mockReturnValue(of(account));

      await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
      expect(request.user).toBeUndefined();
    },
  );

  it('güncel rolü hesap kaydından alır', async () => {
    request.headers.authorization = 'Bearer token';
    jwtService.verifyAsync.mockResolvedValue({ id: 1, role: 'ADMIN', sessionVersion: 2 });
    workforceClient.send.mockReturnValue(of({
      id: 1, username: 'admin', role: 'VIEWER', isActive: true, sessionVersion: 2,
    }));

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user?.role).toBe('VIEWER');
  });

  it('servis bağlantı hatasını oturum hatasına çevirmeden iletir', async () => {
    request.headers.authorization = 'Bearer token';
    jwtService.verifyAsync.mockResolvedValue({ id: 1 });
    const failure = { code: 'ECONNREFUSED' };
    workforceClient.send.mockReturnValue(throwError(() => failure));

    await expect(guard.canActivate(context)).rejects.toEqual(failure);
  });

  // TEST 7
  it('@Public() endpoint token istememeli', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);

    await expect(
      guard.canActivate(context),
    ).resolves.toBe(true);

    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      IS_PUBLIC_KEY,
      [mockHandler, TestController],
    );

    expect(jwtService.verifyAsync).not.toHaveBeenCalled();

    expect(correlationContext.setActor).not.toHaveBeenCalled();
  });
});
