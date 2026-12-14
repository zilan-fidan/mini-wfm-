import { randomInt } from 'node:crypto';
import { parseArgs } from 'node:util';
import { In } from 'typeorm';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import dataSource from '../data-source';
import { Team } from '../teams/entities/team.entity';
import { WorkOrder } from '../work-orders/entities/work-order.entity';
import { WorkOrderPriority } from '../work-orders/enums/work-order-priority.enum';
import { WorkOrderStatus } from '../work-orders/enums/work-order-status.enum';
import { seedInventoryDemo } from './inventory-demo';

const BATCH_SIZE = 500;
const DAY_MS = 86_400_000;
const DISTRICTS = [
  { name: 'Beşiktaş', lat: 41.043, lng: 29.009 },
  { name: 'Kadıköy', lat: 40.991, lng: 29.024 },
  { name: 'Üsküdar', lat: 41.026, lng: 29.015 },
  { name: 'Şişli', lat: 41.061, lng: 28.988 },
  { name: 'Fatih', lat: 41.02, lng: 28.95 },
  { name: 'Bakırköy', lat: 40.98, lng: 28.872 },
  { name: 'Sarıyer', lat: 41.167, lng: 29.057 },
  { name: 'Ataşehir', lat: 40.982, lng: 29.12 },
  { name: 'Maltepe', lat: 40.925, lng: 29.132 },
  { name: 'Kartal', lat: 40.889, lng: 29.188 },
];
const TASKS = [
  'Sokak aydınlatması kontrolü',
  'Yağmur suyu ızgarası temizliği',
  'Yaya geçidi boya yenilemesi',
  'Park sulama hattı onarımı',
  'Kaldırım taşı değişimi',
  'Trafik levhası montajı',
];
const PRIORITIES = Object.values(WorkOrderPriority);
const STATUSES = Object.values(WorkOrderStatus);

function pick<T>(items: readonly T[]): T {
  return items[randomInt(items.length)];
}

function nearbyLocation(center: { lat: number; lng: number }) {
  const radians = Math.PI / 180;
  // Leave room for the difference between spherical and PostGIS spheroidal distance.
  const angularDistance = (2_980 * Math.sqrt(Math.random())) / 6_371_000;
  const bearing = Math.random() * 2 * Math.PI;
  const startLat = center.lat * radians;
  const lat = Math.asin(
    Math.sin(startLat) * Math.cos(angularDistance) +
      Math.cos(startLat) * Math.sin(angularDistance) * Math.cos(bearing),
  );
  const longitudeOffset = Math.atan2(
    Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(startLat),
    Math.cos(angularDistance) - Math.sin(startLat) * Math.sin(lat),
  );

  return { lat: lat / radians, lng: center.lng + longitudeOffset / radians };
}

async function seedDemo() {
  const { values } = parseArgs({
    options: {
      count: { type: 'string', default: '2000' },
      reset: { type: 'boolean', default: false },
    },
  });
  const count = Number(values.count);
  if (
    !/^\d+$/.test(values.count) ||
    !Number.isSafeInteger(count) ||
    count < 1
  ) {
    throw new Error('--count must be a positive integer.');
  }

  await dataSource.initialize();
  const start = performance.now();

  try {
    const deletedCount = await dataSource.transaction(async (manager) => {
      const creator = await manager.findOne(Account, {
        where: {
          isActive: true,
          role: In([AccountRole.ADMIN, AccountRole.PLANNER]),
        },
        order: { id: 'ASC' },
      });
      if (!creator) {
        throw new Error(
          'Create an active admin or planner account before seeding demo work orders.',
        );
      }

      await manager.query(
        'LOCK TABLE workforce.demo_work_order IN SHARE ROW EXCLUSIVE MODE',
      );
      await seedInventoryDemo(manager);
      const teams = await manager.findBy(Team, { isActive: true });
      if (teams.length === 0) {
        throw new Error('Create at least one active team before seeding demo work orders.');
      }

      let deleted = 0;
      if (values.reset) {
        const [result] = await manager.query(`
          WITH removed AS (
            DELETE FROM workforce.work_order AS work_order
            USING workforce.demo_work_order AS demo
            WHERE work_order.id = demo.work_order_id
              AND work_order.code = demo.work_order_code
            RETURNING work_order.id
          )
          SELECT count(*)::integer AS count FROM removed
        `);
        deleted = result.count;
      }

      const now = Date.now();
      for (let offset = 0; offset < count; offset += BATCH_SIZE) {
        const batch = Array.from(
          { length: Math.min(BATCH_SIZE, count - offset) },
          () => {
            const district = pick(DISTRICTS);
            const status = pick(STATUSES);

            return {
              title: `[DEMO] ${district.name} - ${pick(TASKS)}`,
              address: `${district.name}, İstanbul`,
              priority: pick(PRIORITIES),
              status,
              teamId: status === WorkOrderStatus.OPEN ? null : pick(teams).id,
              dueAt: new Date(now + randomInt(-7 * DAY_MS, 14 * DAY_MS)),
              location: nearbyLocation(district),
              createdById: creator.id,
            };
          },
        );

        const { raw: inserted } = await manager
          .createQueryBuilder()
          .insert()
          .into(WorkOrder)
          .values(batch)
          .returning(['id', 'code'])
          .updateEntity(false)
          .execute();

        await manager.query(
          `INSERT INTO workforce.demo_work_order (work_order_id, work_order_code)
           SELECT * FROM unnest($1::int[], $2::varchar[])`,
          [
            inserted.map(({ id }: WorkOrder) => id),
            inserted.map(({ code }: WorkOrder) => code),
          ],
        );
      }

      return deleted;
    });

    console.log(
      `Inserted ${count} demo work orders and loaded inventory definitions, removed ${deletedCount} in ${((performance.now() - start) / 1000).toFixed(2)}s.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

seedDemo().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
