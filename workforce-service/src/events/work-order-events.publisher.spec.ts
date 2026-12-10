import { Logger } from '@nestjs/common';
import { ClientProxy, RmqRecord } from '@nestjs/microservices';
import { NEVER, of, throwError } from 'rxjs';
import { WORK_ORDER_STATUS_CHANGED, WorkOrderEvent } from './work-order-events';
import { WorkOrderEventsPublisher } from './work-order-events.publisher';

const event: WorkOrderEvent = {
  eventId: '00000000-0000-4000-8000-000000000000',
  eventVersion: 1,
  correlationId: 'abc-123',
  eventType: WORK_ORDER_STATUS_CHANGED,
  occurredAt: '2026-11-23T10:00:00.000Z',
  workOrder: { id: 7, code: 'IE-0007', title: 'Arıza', version: 2 },
  fromStatus: 'OPEN',
  toStatus: 'CANCELLED',
  teamId: null,
  reason: 'İptal',
  changedById: 1,
};

describe('WorkOrderEventsPublisher', () => {
  let emit: jest.Mock;
  let publisher: WorkOrderEventsPublisher;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    emit = jest.fn(() => of(undefined));
    publisher = new WorkOrderEventsPublisher({ emit } as unknown as ClientProxy, 50);
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  });

  afterEach(() => jest.restoreAllMocks());

  it('kalıcı olay kimliğini ve correlation id’yi AMQP özelliklerine taşır', async () => {
    await expect(publisher.publishOne(event)).resolves.toBe(true);

    const [[pattern, record]] = emit.mock.calls as [string, RmqRecord<WorkOrderEvent>][];
    expect(pattern).toBe(WORK_ORDER_STATUS_CHANGED);
    expect(record.data).toEqual(event);
    expect(record.options).toMatchObject({ messageId: event.eventId, correlationId: 'abc-123', persistent: true });
  });

  it('RabbitMQ hatası çağırana yansımaz, hata loglanır (B23)', async () => {
    emit.mockReturnValue(throwError(() => new Error('connect ECONNREFUSED 127.0.0.1:5672')));

    await expect(publisher.publishOne(event)).resolves.toBe(false);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('yayınlanamadı'));
  });

  it('Error olmayan bağlantı hatası da okunur biçimde loglanır', async () => {
    emit.mockReturnValue(throwError(() => ({ err: Object.assign(new Error('connect ECONNREFUSED ::1:5672'), { code: 'ECONNREFUSED' }), url: 'amqp://x' })));

    await expect(publisher.publishOne(event)).resolves.toBe(false);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('connect ECONNREFUSED ::1:5672'));
    expect(errorSpy).not.toHaveBeenCalledWith(expect.stringContaining('[object Object]'));
  });

  it('mesajı boş AggregateError içindeki hatalar loglanır', async () => {
    emit.mockReturnValue(throwError(() => new AggregateError([new Error('connect ECONNREFUSED ::1:5672'), new Error('connect ECONNREFUSED 127.0.0.1:5672')])));

    await expect(publisher.publishOne(event)).resolves.toBe(false);

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED ::1:5672; connect ECONNREFUSED 127.0.0.1:5672'));
  });

  it('emit senkron hata fırlatsa da publish hata fırlatmaz', async () => {
    emit.mockImplementation(() => { throw new Error('boom'); });

    await expect(publisher.publishOne(event)).resolves.toBe(false);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('boom'));
  });

  it('bağlantı asılı kalırsa süre sınırında vazgeçer ve loglar', async () => {
    emit.mockReturnValue(NEVER);

    await expect(publisher.publishOne(event)).resolves.toBe(false);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Timeout'));
  });
});
