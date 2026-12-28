import { Inject, Injectable, Logger } from '@nestjs/common';
import { ClientProxy, RmqRecordBuilder } from '@nestjs/microservices';
import { Interval } from '@nestjs/schedule';
import { lastValueFrom, timeout } from 'rxjs';
import { DataSource } from 'typeorm';

export const GRAPH_EVENTS_CLIENT = 'GRAPH_EVENTS_CLIENT';

@Injectable()
export class InventoryGraphPublisher {
  private readonly logger = new Logger(InventoryGraphPublisher.name);
  private running = false;

  constructor(private readonly db: DataSource, @Inject(GRAPH_EVENTS_CLIENT) private readonly client: ClientProxy) {}

  @Interval(1000)
  async flush(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.db.transaction(async (manager) => {
        const [{ locked }] = await manager.query('SELECT pg_try_advisory_xact_lock(429168, 1) AS locked');
        if (!locked) return;
        const batch: { revision: string; kind: string; key: string; transactionId: string; data: unknown }[] = await manager.query(`
          SELECT id::text AS revision, kind, entity_key AS key, transaction_id AS "transactionId", payload AS data
          FROM workforce.inventory_graph_outbox ORDER BY id LIMIT 50
        `);
        for (const event of batch) {
          const packet = new RmqRecordBuilder(event).setOptions({ persistent: true, messageId: event.revision }).build();
          await lastValueFrom(this.client.emit(event.kind, packet).pipe(timeout(5000)), { defaultValue: undefined });
        }
        if (batch.length) {
          await manager.query('DELETE FROM workforce.inventory_graph_outbox WHERE id = ANY($1::bigint[])',
            [batch.map(({ revision }) => revision)]);
        }
      });
    } catch (error) {
      this.logger.warn(`Graf olayları bekletiliyor: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.running = false;
    }
  }
}
