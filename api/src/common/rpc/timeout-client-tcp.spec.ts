import { ServiceUnavailableException } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom, NEVER, of, throwError } from 'rxjs';
import { RPC_TIMEOUT_MESSAGE, TimeoutClientTcp } from './timeout-client-tcp';

describe('TimeoutClientTcp', () => {
  const client = new TimeoutClientTcp({ host: '127.0.0.1', port: 1, timeoutMs: 20 });
  let send: jest.SpyInstance;

  beforeEach(() => {
    // super.send() ClientProxy'den gelir; gerçek TCP bağlantısı kurulmaz
    send = jest.spyOn(ClientProxy.prototype, 'send');
  });

  afterEach(() => send.mockRestore());

  it('servis süre içinde yanıt verirse sonucu aynen döndürür', async () => {
    send.mockReturnValue(of({ id: 1 }));

    await expect(firstValueFrom(client.send('findOneWorkOrder', 1))).resolves.toEqual({ id: 1 });
    expect(send).toHaveBeenCalledWith('findOneWorkOrder', 1);
  });

  it('servis yanıt vermezse süre dolunca 503 hatası verir', async () => {
    send.mockReturnValue(NEVER);

    const result = firstValueFrom(client.send('findOneWorkOrder', 1));

    await expect(result).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(result).rejects.toThrow(RPC_TIMEOUT_MESSAGE);
  });

  it('servisin kendi hatasını değiştirmeden iletir', async () => {
    const serviceError = { statusCode: 404, message: 'İş emri bulunamadı' };
    send.mockReturnValue(throwError(() => serviceError));

    await expect(firstValueFrom(client.send('findOneWorkOrder', 1))).rejects.toBe(serviceError);
  });
});
