import { Controller, Inject, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Ctx, EventPattern, MessagePattern, Payload, RmqContext, RpcException, Transport, type MicroserviceOptions } from '@nestjs/microservices';
import neo4j from 'neo4j-driver';
import { setTimeout as delay } from 'node:timers/promises';
import { loadConfig } from './config';
import { parseEvent, type GraphEvent } from './graph-event';
import { InventoryQueries } from './inventory-queries';
import { GraphProjection } from './graph-projection';

const PROJECTION = 'INVENTORY_GRAPH_PROJECTION';
const QUARANTINE_QUEUE = 'INVENTORY_GRAPH_QUARANTINE_QUEUE';

@Controller()
class InventoryGraphController {
  constructor(
    @Inject(PROJECTION) private readonly graph: GraphProjection,
    private readonly queries: InventoryQueries,
    @Inject(QUARANTINE_QUEUE) private readonly quarantineQueue: string,
  ) {}

  @MessagePattern('inventoryGraph.counts')
  counts() { return this.graph.counts(); }

  @MessagePattern('inventoryGraph.bom', Transport.TCP)
  bom(@Payload() { id, quantity }: { id: number; quantity: number }) {
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000000 || quantity !== Number(quantity.toFixed(6))) {
      throw new RpcException({ statusCode: 400, message: 'Geçersiz BOM miktarı' });
    }
    return this.queries.bom(id, quantity);
  }

  @MessagePattern('inventoryGraph.impact', Transport.TCP)
  impact(@Payload() { id }: { id: number }) { return this.queries.impact(id); }

  @MessagePattern('inventoryGraph.materialSources', Transport.TCP)
  materialSources(@Payload() { id }: { id: number }) { return this.queries.materialSources(id); }

  @EventPattern<string>('warehouseChanged', Transport.RMQ)
  warehouse(@Payload() data: unknown, @Ctx() context: RmqContext) { return this.apply('warehouseChanged', data, context); }

  @EventPattern<string>('warehouseLinksChanged', Transport.RMQ)
  links(@Payload() data: unknown, @Ctx() context: RmqContext) { return this.apply('warehouseLinksChanged', data, context); }

  @EventPattern<string>('materialChanged', Transport.RMQ)
  material(@Payload() data: unknown, @Ctx() context: RmqContext) { return this.apply('materialChanged', data, context); }

  @EventPattern<string>('materialComponentsChanged', Transport.RMQ)
  components(@Payload() data: unknown, @Ctx() context: RmqContext) { return this.apply('materialComponentsChanged', data, context); }

  @EventPattern<string>('materialSubstitutesChanged', Transport.RMQ)
  substitutes(@Payload() data: unknown, @Ctx() context: RmqContext) { return this.apply('materialSubstitutesChanged', data, context); }

  @EventPattern<string>('stockChanged', Transport.RMQ)
  stock(@Payload() data: unknown, @Ctx() context: RmqContext) { return this.apply('stockChanged', data, context); }

  @EventPattern<string>('workOrderMaterialsChanged', Transport.RMQ)
  order(@Payload() data: unknown, @Ctx() context: RmqContext) { return this.apply('workOrderMaterialsChanged', data, context); }

  private async apply(kind: GraphEvent['kind'], data: unknown, context: RmqContext) {
    const channel = context.getChannelRef();
    const message = context.getMessage();
    let event: GraphEvent;
    try {
      event = parseEvent(data, kind);
    } catch (error) {
      console.error('Geçersiz graf olayı', error);
      try {
        await channel.assertQueue(this.quarantineQueue, { durable: true });
        await new Promise<void>((resolve, reject) => {
          channel.sendToQueue(this.quarantineQueue, message.content, {
            persistent: true,
            messageId: message.properties.messageId,
            headers: { ...message.properties.headers, 'graph-rejected-kind': kind },
          }, (publishError: Error | null) => publishError ? reject(publishError) : resolve());
        });
        channel.ack(message);
      } catch (publishError) {
        console.error('Graf karantina kuyruğu yazılamadı', publishError);
        await delay(3000);
        channel.nack(message, false, true);
      }
      return;
    }
    try {
      await this.graph.apply(event);
      channel.ack(message);
    } catch (error) {
      console.error(`Graf olayı bekletiliyor: ${event.revision}`, error);
      await delay(3000);
      channel.nack(message, false, true);
    }
  }
}

async function main() {
  const config = loadConfig();
  const driver = neo4j.driver(config.NEO4J_URI, neo4j.auth.basic(config.NEO4J_USER, config.NEO4J_PASSWORD), {
    disableLosslessIntegers: true, maxTransactionRetryTime: 5000,
  });
  const graph = new GraphProjection(driver);

  @Module({
    controllers: [InventoryGraphController],
    providers: [
      { provide: PROJECTION, useValue: graph },
      { provide: InventoryQueries, useValue: new InventoryQueries(driver) },
      { provide: QUARANTINE_QUEUE, useValue: `${config.GRAPH_RABBITMQ_QUEUE}.dead-letter` },
    ],
  })
  class GraphModule {}

  await graph.connect();
  const rmq = await NestFactory.createMicroservice<MicroserviceOptions>(GraphModule, {
    transport: Transport.RMQ,
    options: {
      urls: [config.RABBITMQ_URL], queue: config.GRAPH_RABBITMQ_QUEUE,
      noAck: false, prefetchCount: 1, queueOptions: { durable: true, arguments: { 'x-single-active-consumer': true } },
    },
  });
  const tcp = await NestFactory.createMicroservice<MicroserviceOptions>(GraphModule, {
    transport: Transport.TCP, options: { host: config.LISTEN_HOST, port: config.PORT },
  });

  await rmq.listen();
  await tcp.listen();
  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    await Promise.allSettled([rmq.close(), tcp.close()]);
    await driver.close();
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}

void main().catch((error) => {
  console.error(error);
  process.exit(1);
});
