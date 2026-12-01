import { RmqContext, ServerRMQ } from '@nestjs/microservices';
import type { ReadPacket } from '@nestjs/microservices';
import type { ConfirmChannel } from 'amqplib';
import { InvalidEventError } from '../common/events/work-order-events';
import { deadLetterQueue, handleWithManualAck } from './manual-ack';

export class NotificationRmqServer extends ServerRMQ {
  override async setupChannel(channel: ConfirmChannel, callback: () => void): Promise<void> {
    if (this.isClosing) return;
    await channel.assertQueue(deadLetterQueue(this.queue), { durable: true });
    await super.setupChannel(channel, callback);
  }

  override async handleEvent(pattern: string, packet: ReadPacket, context: RmqContext) {
    if (this.getHandlerByPattern(pattern)) return super.handleEvent(pattern, packet, context);

    await handleWithManualAck(context, this.logger, 'Bilinmeyen bildirim olayı', async () => {
      throw new InvalidEventError('Olay için tüketici bulunamadı');
    });
  }
}
