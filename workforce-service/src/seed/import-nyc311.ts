import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { In } from 'typeorm';
import { Account } from '../account/entities/account.entity';
import { AccountRole } from '../account/entities/account-role.enum';
import dataSource from '../data-source';
import { WorkOrderStatus } from '../work-orders/enums/work-order-status.enum';
import { OPEN_WORK_ORDER_STATUSES } from '../work-orders/overdue/overdue-work-orders.service';
import { DISTRICTS } from './istanbul-districts';
import {
  assignAreasToTeams, buildPlan, COMPLAINT_TYPES, createLocationMapper, NYC311_FIELDS, NYC311_SOURCE, Nyc311Record,
  seededShuffle, TeamCapacity,
} from './nyc311/nyc311.mapping';

const DATASET_URL = 'https://data.cityofnewyork.us/resource/erm2-nwe9.json';
const PAGE_SIZE = 50_000;
const BATCH_SIZE = 500;
const DAY_MS = 86_400_000;

function positiveInteger(name: string, value: string): number {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error(`--${name} must be a positive integer.`);
  }
  return number;
}

async function fetchRecords(days: number, now: Date): Promise<Nyc311Record[]> {
  const since = new Date(now.getTime() - days * DAY_MS).toISOString().slice(0, 10);
  const types = Object.keys(COMPLAINT_TYPES).map((type) => `'${type.replaceAll("'", "''")}'`).join(',');
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (process.env.NYC_OPEN_DATA_APP_TOKEN) headers['X-App-Token'] = process.env.NYC_OPEN_DATA_APP_TOKEN;

  const records: Nyc311Record[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const url = new URL(DATASET_URL);
    url.searchParams.set('$select', NYC311_FIELDS.join(','));
    url.searchParams.set('$where', `created_date >= '${since}' AND complaint_type IN (${types}) AND latitude IS NOT NULL`);
    url.searchParams.set('$order', 'unique_key');
    url.searchParams.set('$limit', String(PAGE_SIZE));
    url.searchParams.set('$offset', String(offset));

    const response = await fetch(url, { headers, signal: AbortSignal.timeout(180_000) });
    if (!response.ok) {
      throw new Error(`NYC Open Data request failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
    }
    const page = (await response.json()) as Nyc311Record[];
    records.push(...page);
    console.log(`Fetched ${records.length} NYC 311 records since ${since}.`);
    if (page.length < PAGE_SIZE) return records;
  }
}

async function readRecords(path: string): Promise<Nyc311Record[]> {
  const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error(`${path} must contain a JSON array of NYC 311 records.`);
  return parsed as Nyc311Record[];
}

async function importNyc311() {
  const { values } = parseArgs({
    options: {
      count: { type: 'string', default: '2000' },
      days: { type: 'string', default: '30' },
      seed: { type: 'string', default: '1' },
      file: { type: 'string' },
      save: { type: 'string' },
      reset: { type: 'boolean', default: false },
      'notify-overdue': { type: 'boolean', default: false },
    },
  });
  const count = positiveInteger('count', values.count);
  const days = positiveInteger('days', values.days);
  const seed = positiveInteger('seed', values.seed);
  if (values.file && values.save) throw new Error('--save can only be used when fetching, not with --file.');

  const now = new Date();
  const records = values.file ? await readRecords(values.file) : await fetchRecords(days, now);
  if (values.save) {
    await writeFile(values.save, JSON.stringify(records));
    console.log(`Saved ${records.length} records to ${values.save}.`);
  }

  // Merkezler örneklenen kayıtlardan değil tüm veriden hesaplanır: aynı dosya, aynı yerleşim.
  const locate = createLocationMapper(records, DISTRICTS);
  const candidates = records.flatMap((record) => {
    const plan = buildPlan(record, now);
    const location = plan && locate(record);
    return plan && location ? [{ plan, location }] : [];
  });
  console.log(`${candidates.length} of ${records.length} records can be imported as work orders.`);

  await dataSource.initialize();
  const start = performance.now();

  try {
    const summary = await dataSource.transaction(async (manager) => {
      const creator = await manager.findOne(Account, {
        where: { isActive: true, role: In([AccountRole.ADMIN, AccountRole.PLANNER]) },
        order: { id: 'ASC' },
      });
      if (!creator) {
        throw new Error('Create an active admin or planner account before importing work orders.');
      }

      await manager.query('LOCK TABLE workforce.imported_work_order IN SHARE ROW EXCLUSIVE MODE');

      let deleted = 0;
      if (values.reset) {
        const [result] = await manager.query(
          `WITH removed AS (
             DELETE FROM workforce.work_order AS work_order
             USING workforce.imported_work_order AS imported
             WHERE work_order.id = imported.work_order_id AND imported.source = $1
             RETURNING work_order.id
           )
           SELECT count(*)::integer AS count FROM removed`,
          [NYC311_SOURCE],
        );
        deleted = result.count;
      }

      // Atanmış iş emri yalnızca aktif üyesi olan aktif ekibe verilir (bkz. resolveAssignment).
      // Kilit sırası work_order → team → workforce_user (teams/team-integrity.ts).
      const teams: TeamCapacity[] = await manager.query(`
        SELECT team.id, (
          SELECT count(*)::integer FROM workforce.workforce_user AS member
          WHERE member.team_id = team.id AND member.is_active
        ) AS members
        FROM workforce.team AS team
        WHERE team.is_active AND EXISTS (
          SELECT 1 FROM workforce.workforce_user AS member
          WHERE member.team_id = team.id AND member.is_active
        )
        ORDER BY team.id
        FOR SHARE OF team
      `);
      // Önceki aktarımların ekip yükleri de hesaba katılır: toplam dağılım ekip büyüklüğüyle orantılı kalır.
      const previousLoads = new Map<number, number>(
        (await manager.query(
          `SELECT work_order.team_id, count(*)::integer AS count
           FROM workforce.work_order AS work_order
           JOIN workforce.imported_work_order AS imported ON imported.work_order_id = work_order.id
           WHERE imported.source = $1 AND work_order.team_id IS NOT NULL
           GROUP BY work_order.team_id`,
          [NYC311_SOURCE],
        )).map(({ team_id, count }: { team_id: number; count: number }) => [team_id, count]),
      );

      const existing = new Set<string>(
        (await manager.query('SELECT external_id FROM workforce.imported_work_order WHERE source = $1', [NYC311_SOURCE]))
          .map(({ external_id }: { external_id: string }) => external_id),
      );
      const fresh = candidates.filter(({ plan }) => !existing.has(plan.externalId));
      const selected = seededShuffle(fresh, seed).slice(0, count);
      if (selected.some(({ plan }) => plan.assigned) && teams.length === 0) {
        throw new Error('Create at least one active team with an active member before importing assigned work orders.');
      }

      // Her küme (mahalle kurulu) tek bir ekibe gider; ekiplerin iş sayısı aktif üye sayısıyla orantılıdır.
      const areaLoads = new Map<string, number>();
      for (const { plan, location } of selected) {
        if (plan.assigned) areaLoads.set(location.area, (areaLoads.get(location.area) ?? 0) + 1);
      }
      const areaTeams = areaLoads.size > 0 ? assignAreasToTeams(areaLoads, teams, previousLoads) : new Map<string, number>();

      for (let offset = 0; offset < selected.length; offset += BATCH_SIZE) {
        const batch = selected.slice(offset, offset + BATCH_SIZE);
        // Kimlikler önceden alınır: geçmiş ve kaynak satırları iş emirleriyle sırayla eşleşir.
        const ids: number[] = (await manager.query(
          `SELECT nextval(pg_get_serial_sequence('workforce.work_order', 'id'))::integer AS id
           FROM generate_series(1, $1)`,
          [batch.length],
        )).map(({ id }: { id: number }) => id);

        const rows = batch.map(({ plan, location }, index) => {
          const teamId = plan.assigned ? areaTeams.get(location.area)! : null;
          const overdue = (OPEN_WORK_ORDER_STATUSES as readonly WorkOrderStatus[]).includes(plan.status) && plan.dueAt <= now;
          return {
            id: ids[index], plan, location, teamId,
            // Aktarımdan önce gecikmiş işler için yüzlerce eski gecikme bildirimi üretilmesin.
            overdueNotifiedAt: overdue && !values['notify-overdue'] ? now : null,
          };
        });

        await manager.query(
          `INSERT INTO workforce.work_order (
             id, title, description, priority, status, team_id, due_at, location, address,
             overdue_notified_at, version, created_by_id, created_at, updated_at
           )
           SELECT id, title, description, priority::workforce.work_order_priority_enum,
                  status::workforce.work_order_status_enum, team_id, due_at,
                  ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography, address,
                  overdue_notified_at, version, $1, created_at, updated_at
           FROM unnest(
             $2::int[], $3::varchar[], $4::text[], $5::text[], $6::text[], $7::int[], $8::timestamptz[],
             $9::float8[], $10::float8[], $11::varchar[], $12::timestamptz[], $13::int[],
             $14::timestamptz[], $15::timestamptz[]
           ) AS input(
             id, title, description, priority, status, team_id, due_at, lat, lng, address,
             overdue_notified_at, version, created_at, updated_at
           )`,
          [
            creator.id,
            rows.map((row) => row.id),
            rows.map(({ plan, location }) => `[NYC311] ${location.district.name} - ${plan.label}`),
            rows.map(({ plan }) => plan.description),
            rows.map(({ plan }) => plan.priority),
            rows.map(({ plan }) => plan.status),
            rows.map((row) => row.teamId),
            rows.map(({ plan }) => plan.dueAt),
            rows.map(({ location }) => location.lat),
            rows.map(({ location }) => location.lng),
            rows.map(({ location }) => `${location.district.name}, İstanbul`),
            rows.map((row) => row.overdueNotifiedAt),
            // Her durum geçişi sürümü bir artırır; oluşturma kaydı sürüm 1'dir.
            rows.map(({ plan }) => plan.history.length),
            rows.map(({ plan }) => plan.createdAt),
            rows.map(({ plan }) => plan.updatedAt),
          ],
        );

        const steps = rows.flatMap((row) => row.plan.history.map((step) => ({ ...step, row })));
        await manager.query(
          `INSERT INTO workforce.work_order_status_history (
             work_order_id, from_status, to_status, team_id, reason, changed_by_id, changed_at
           )
           SELECT work_order_id, from_status::workforce.work_order_status_enum,
                  to_status::workforce.work_order_status_enum, team_id, reason, $1, changed_at
           FROM unnest($2::int[], $3::text[], $4::text[], $5::int[], $6::varchar[], $7::timestamptz[])
             AS input(work_order_id, from_status, to_status, team_id, reason, changed_at)`,
          [
            creator.id,
            steps.map(({ row }) => row.id),
            steps.map((step) => step.fromStatus),
            steps.map((step) => step.toStatus),
            steps.map((step) => (step.withTeam ? step.row.teamId : null)),
            steps.map((step) => step.reason),
            steps.map((step) => step.changedAt),
          ],
        );

        await manager.query(
          `INSERT INTO workforce.imported_work_order (work_order_id, source, external_id)
           SELECT work_order_id, $1, external_id FROM unnest($2::int[], $3::varchar[]) AS input(work_order_id, external_id)`,
          [NYC311_SOURCE, rows.map((row) => row.id), rows.map(({ plan }) => plan.externalId)],
        );
      }

      return { inserted: selected.length, deleted, skipped: candidates.length - fresh.length };
    });

    console.log(
      `Imported ${summary.inserted} NYC 311 work orders, removed ${summary.deleted}, ` +
        `skipped ${summary.skipped} already imported, in ${((performance.now() - start) / 1000).toFixed(2)}s.`,
    );
  } finally {
    await dataSource.destroy();
  }
}

importNyc311().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
