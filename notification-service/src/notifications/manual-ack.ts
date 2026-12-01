import type { LoggerService } from '@nestjs/common';
import { RmqContext } from '@nestjs/microservices';
import type { ConfirmChannel, Message } from 'amqplib';
import { randomUUID } from 'node:crypto';
import { InvalidEventError } from '../common/events/work-order-events';

const RETRY_DELAYS_MS = [1000, 5000, 15000];
const TRANSFER_TIMEOUT_MS = 5000;
const RETRY_HEADER = 'notification-retry-count';
const TRANSFER_HEADER = 'notification-transfer-id';

export const deadLetterQueue = (queue: string) => `${queue}.dead-letter`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const pendingReturns = new WeakMap<ConfirmChannel, Map<string, () => void>>();

function trackReturns(channel: ConfirmChannel): Map<string, () => void> {
  const tracked = pendingReturns.get(channel);
  if (tracked) return tracked;

  const transfers = new Map<string, () => void>();
  channel.on('return', (message: Message) => {
    const id = message.properties.headers?.[TRANSFER_HEADER];
    if (typeof id === 'string') transfers.get(id)?.();
  });
  pendingReturns.set(channel, transfers);
  return transfers;
}

/** Publish the original body and confirm routing before acknowledging the source delivery. */
function transfer(
  channel: ConfirmChannel,
  message: Message,
  destination: string,
  headers: Record<string, unknown>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const transferId = randomUUID();
    let returned = false;
    const transfers = trackReturns(channel);
    transfers.set(transferId, () => { returned = true; });
    const finish = (error?: unknown) => {
      clearTimeout(timer);
      transfers.delete(transferId);
      if (error) reject(error);
      else if (returned) reject(new Error(`Mesaj ${destination} kuyruğuna yönlendirilemedi`));
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error('RabbitMQ yayın onayı zaman aşımına uğradı')), TRANSFER_TIMEOUT_MS);
    try {
      channel.sendToQueue(destination, message.content, {
        ...message.properties,
        // Yeni kopyanın ömrünü orijinal mesajın TTL'iyle sınırlama.
        expiration: undefined,
        persistent: true,
        mandatory: true,
        headers: { ...message.properties.headers, ...headers, [TRANSFER_HEADER]: transferId },
      }, finish);
    } catch (error) {
      finish(error);
    }
  });
}

export async function handleWithManualAck(
  context: RmqContext,
  logger: LoggerService,
  label: string,
  work: () => Promise<void>,
): Promise<void> {
  const channel = context.getChannelRef() as ConfirmChannel;
  const message = context.getMessage() as Message;

  try {
    await work();
  } catch (error) {
    const source = message.fields.routingKey;
    const count = message.properties.headers?.[RETRY_HEADER];
    const retries = typeof count === 'number' && Number.isSafeInteger(count) && count > 0 ? count : 0;
    const invalid = error instanceof InvalidEventError;
    const retryDelay = RETRY_DELAYS_MS[retries];
    const quarantine = invalid || retryDelay === undefined;
    const destination = quarantine ? deadLetterQueue(source) : source;

    logger.error(
      `${label} işlenemedi, hedef=${destination} yenidenDeneme=${retries}`,
      error instanceof Error ? error.stack : String(error),
    );
    if (!quarantine) await sleep(retryDelay);

    try {
      await transfer(channel, message, destination, quarantine ? {
        'notification-failure-reason': invalid ? 'invalid-event' : 'retries-exhausted',
        'notification-source-queue': source,
        'notification-failed-at': new Date().toISOString(),
      } : { [RETRY_HEADER]: retries + 1 });
    } catch (transferError) {
      logger.error(`${label} hedef kuyruğa taşınamadı, yeniden kuyruğa alınacak`, transferError);
      await sleep(RETRY_DELAYS_MS[0]);
      channel.nack(message, false, true);
      return;
    }
  }

  channel.ack(message);
}
