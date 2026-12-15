import { Controller } from '@nestjs/common';
import { MessagePattern } from '@nestjs/microservices';
import { DataSource } from 'typeorm';
import { inventoryGraphRecordsSql, inventoryGraphSnapshotSql } from './inventory-graph-export';

@Controller()
export class InventoryGraphController {
  constructor(private readonly db: DataSource) {}

  @MessagePattern('exportInventoryGraph')
  exportInventoryGraph() {
    return this.db.transaction('REPEATABLE READ', async (manager) => {
      const [{ snapshot }] = await manager.query(inventoryGraphSnapshotSql);
      const records = await manager.query(inventoryGraphRecordsSql);
      return { snapshot, records };
    });
  }
}
