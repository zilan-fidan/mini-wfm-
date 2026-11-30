import {CanActivate,ExecutionContext,Inject,Injectable,ServiceUnavailableException,UnauthorizedException,} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import type { Request } from 'express';
import { firstValueFrom, timeout, TimeoutError } from 'rxjs';
import { WORKFORCE_SERVICE } from '../../constants';
import { CorrelationContextService } from '../../common/correlation/correlation-context.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import type { JwtPayload } from '../types/jwt-payload.type';

type SessionAccount = Required<JwtPayload> & { isActive: boolean };
const SESSION_LOOKUP_TIMEOUT_MS = 3000;

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly correlationContext: CorrelationContextService,
    @Inject(WORKFORCE_SERVICE) private readonly workforceClient: ClientProxy,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const authorization = request.headers.authorization;
    if (!authorization) throw new UnauthorizedException('Token bulunamadı');

    const [type, token] = authorization.split(' ');
    if (type !== 'Bearer' || !token) throw new UnauthorizedException('Geçersiz token');

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch {
      throw new UnauthorizedException('Geçersiz veya süresi dolmuş token');
    }
    if (!Number.isSafeInteger(payload?.id) || payload.id < 1) {
      throw new UnauthorizedException('Geçersiz token');
    }

    let account: SessionAccount | null;
    try {
      account = await firstValueFrom(
        this.workforceClient.send<SessionAccount | null>('findSessionAccount', payload.id)
          .pipe(timeout(SESSION_LOOKUP_TIMEOUT_MS)),
      );
    } catch (error) {
      if (error instanceof TimeoutError) {
        throw new ServiceUnavailableException('Oturum şu anda doğrulanamıyor');
      }
      throw error;
    }

    // Tokens issued before the migration belong to the initial session version.
    if (!account?.isActive || account.sessionVersion !== (payload.sessionVersion ?? 0)) {
      throw new UnauthorizedException('Oturum sona erdi, tekrar giriş yapın');
    }

    const actor = { id: account.id, username: account.username, role: account.role };
    (request as Request & { user: JwtPayload }).user = actor;
    this.correlationContext.setActor(actor);

    return true;
  }
}
