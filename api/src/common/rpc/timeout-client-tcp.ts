import { ServiceUnavailableException } from '@nestjs/common';
import { ClientTCP, type TcpClientOptions } from '@nestjs/microservices';
import { catchError, Observable, throwError, timeout, TimeoutError } from 'rxjs';

export const RPC_TIMEOUT_MESSAGE = 'Servis zamanında yanıt vermedi';

export type TimeoutTcpOptions = NonNullable<TcpClientOptions['options']> & { timeoutMs: number };

// Her send() çağrısına ortak süre sınırı koyar; controller'ların tek tek timeout eklemesi gerekmez.
// Süre dolunca abonelik kapanır, bekleyen yanıt kaydı silinir ve istek 503 ile biter.
// Not: Karşı servis işi bitirmiş olabilir; süre sınırı yalnızca beklemeyi keser, işlemi geri almaz.
export class TimeoutClientTcp extends ClientTCP {
  private readonly timeoutMs: number;

  constructor(options: TimeoutTcpOptions) {
    super(options);
    this.timeoutMs = options.timeoutMs;
  }

  override send<TResult = unknown, TInput = unknown>(pattern: unknown, data: TInput): Observable<TResult> {
    return super.send<TResult, TInput>(pattern, data).pipe(
      timeout({ first: this.timeoutMs }),
      catchError((error: unknown) =>
        throwError(() =>
          error instanceof TimeoutError ? new ServiceUnavailableException(RPC_TIMEOUT_MESSAGE) : error,
        ),
      ),
    );
  }
}
