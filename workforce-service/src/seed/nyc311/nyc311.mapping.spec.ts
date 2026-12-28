import { WorkOrderPriority } from '../../work-orders/enums/work-order-priority.enum';
import { WorkOrderStatus } from '../../work-orders/enums/work-order-status.enum';
import { WORK_ORDER_TRANSITIONS } from '../../work-orders/constants/work-order-transitions';
import { DISTRICTS } from '../istanbul-districts';
import {
  assignAreasToTeams, buildPlan, createLocationMapper, fixMojibake, Nyc311Record, parseLocalTime, priorityFor, seededShuffle,
} from './nyc311.mapping';

const NOW = new Date('2026-12-25T12:00:00+03:00');

function record(overrides: Partial<Nyc311Record> = {}): Nyc311Record {
  return {
    unique_key: '71577290',
    created_date: '2026-12-20T10:00:00.000',
    complaint_type: 'Street Condition',
    descriptor: 'Pothole',
    status: 'Closed',
    closed_date: '2026-12-22T10:00:00.000',
    resolution_description: 'The Department of Transportation inspected this complaint and repaired the problem.',
    incident_address: 'NEREID AVENUE',
    borough: 'BRONX',
    community_board: '12 BRONX',
    latitude: '40.898',
    longitude: '-73.854',
    ...overrides,
  };
}

function distanceMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const lngMeters = 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot((a.lng - b.lng) * lngMeters, (a.lat - b.lat) * 110_574);
}

describe('parseLocalTime', () => {
  it('reads the New York wall clock as Istanbul time', () => {
    expect(parseLocalTime('2026-12-23T13:47:42.000')?.toISOString()).toBe('2026-12-23T10:47:42.000Z');
  });

  it('returns null for missing or malformed values', () => {
    expect(parseLocalTime(undefined)).toBeNull();
    expect(parseLocalTime('yesterday')).toBeNull();
  });
});

describe('priorityFor', () => {
  it('uses the complaint type default', () => {
    expect(priorityFor('Sidewalk Condition', 'Broken Sidewalk')).toBe(WorkOrderPriority.LOW);
    expect(priorityFor('Traffic Signal Condition', 'Pedestrian Signal')).toBe(WorkOrderPriority.HIGH);
  });

  it('raises safety-critical descriptors to urgent', () => {
    expect(priorityFor('Water Maintenance', 'Water Main Break')).toBe(WorkOrderPriority.URGENT);
    expect(priorityFor('Street Condition', 'Cave-in')).toBe(WorkOrderPriority.URGENT);
    expect(priorityFor('Traffic Signal Condition', 'Controller')).toBe(WorkOrderPriority.URGENT);
    expect(priorityFor('Street Sign - Missing', 'Stop')).toBe(WorkOrderPriority.URGENT);
  });
});

describe('buildPlan', () => {
  it('turns a repaired request into a completed work order with an ordered history', () => {
    const plan = buildPlan(record(), NOW)!;

    expect(plan.status).toBe(WorkOrderStatus.COMPLETED);
    expect(plan.assigned).toBe(true);
    expect(plan.priority).toBe(WorkOrderPriority.MEDIUM);
    expect(plan.history.map((step) => step.toStatus)).toEqual([
      WorkOrderStatus.OPEN, WorkOrderStatus.ASSIGNED, WorkOrderStatus.IN_PROGRESS, WorkOrderStatus.COMPLETED,
    ]);
    expect(plan.history[0].changedAt.toISOString()).toBe('2026-12-20T07:00:00.000Z');
    expect(plan.history[3].changedAt.toISOString()).toBe('2026-12-22T07:00:00.000Z');
    expect(plan.updatedAt).toEqual(plan.history[3].changedAt);
    expect(plan.dueAt.toISOString()).toBe('2026-12-27T07:00:00.000Z');
    expect(plan.description).toContain('NYC 311 #71577290');
  });

  it('only uses transitions allowed by the work order state machine', () => {
    const statuses = ['Open', 'Assigned', 'Pending', 'In Progress', 'Closed'];
    const resolutions = [
      'The Department of Transportation inspected this complaint and repaired the problem.',
      'The Department of Environmental Protection determined that this complaint is a duplicate of a previously filed complaint.',
      'NYC Parks visited the location but could not find the tree condition you reported.',
    ];
    for (const status of statuses) {
      for (const resolution_description of resolutions) {
        const plan = buildPlan(record({ status, resolution_description }), NOW)!;
        for (const step of plan.history.slice(1)) {
          expect(WORK_ORDER_TRANSITIONS[step.fromStatus!]).toContain(step.toStatus);
        }
        for (let i = 1; i < plan.history.length; i++) {
          expect(plan.history[i].changedAt.getTime()).toBeGreaterThan(plan.history[i - 1].changedAt.getTime());
        }
      }
    }
  });

  it('cancels duplicates directly from open without a team', () => {
    const plan = buildPlan(record({
      resolution_description: 'The Department of Environmental Protection determined that this complaint is a duplicate of a previously filed complaint.',
    }), NOW)!;

    expect(plan.status).toBe(WorkOrderStatus.CANCELLED);
    expect(plan.assigned).toBe(false);
    expect(plan.history.map((step) => step.toStatus)).toEqual([WorkOrderStatus.OPEN, WorkOrderStatus.CANCELLED]);
    expect(plan.history[1].reason).toMatch(/Mükerrer/);
  });

  it('cancels requests where nothing was found after the team was assigned', () => {
    const plan = buildPlan(record({
      resolution_description: 'NYC Parks visited the location but could not find the tree condition you reported.',
    }), NOW)!;

    expect(plan.history.map((step) => step.toStatus)).toEqual([
      WorkOrderStatus.OPEN, WorkOrderStatus.ASSIGNED, WorkOrderStatus.CANCELLED,
    ]);
    expect(plan.history.every((step, index) => step.withTeam === index > 0)).toBe(true);
  });

  it('keeps open requests unassigned', () => {
    const plan = buildPlan(record({ status: 'Open', closed_date: undefined }), NOW)!;

    expect(plan.status).toBe(WorkOrderStatus.OPEN);
    expect(plan.assigned).toBe(false);
    expect(plan.history).toHaveLength(1);
  });

  it('places the last known transition of an in-progress request at its last action', () => {
    const plan = buildPlan(record({
      status: 'In Progress', closed_date: undefined, resolution_action_updated_date: '2026-12-21T10:00:00.000',
    }), NOW)!;

    expect(plan.history.at(-1)!.toStatus).toBe(WorkOrderStatus.IN_PROGRESS);
    expect(plan.history.at(-1)!.changedAt.toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });

  it('skips unknown types, unknown statuses and closings before the opening', () => {
    expect(buildPlan(record({ complaint_type: 'Noise' }), NOW)).toBeNull();
    expect(buildPlan(record({ status: 'Archived' }), NOW)).toBeNull();
    expect(buildPlan(record({ closed_date: '2026-12-19T10:00:00.000' }), NOW)).toBeNull();
    expect(buildPlan(record({ created_date: 'not a date' }), NOW)).toBeNull();
  });
});

describe('createLocationMapper', () => {
  const records = [
    record({ unique_key: '1', latitude: '40.90', longitude: '-73.85' }),
    record({ unique_key: '2', latitude: '40.91', longitude: '-73.86' }),
    record({ unique_key: '3', latitude: '40.89', longitude: '-73.84' }),
    record({ unique_key: '4', community_board: '03 BROOKLYN', latitude: '40.68', longitude: '-73.91' }),
    record({ unique_key: '5', latitude: undefined }),
  ];
  const locate = createLocationMapper(records, DISTRICTS);

  it('moves every point near the center of its Istanbul district', () => {
    for (const item of records.slice(0, 4)) {
      const location = locate(item)!;
      expect(distanceMeters(location, location.district)).toBeLessThanOrEqual(2_900);
    }
  });

  it('keeps points of one community board in the same district and preserves their layout', () => {
    const [a, b, c] = records.slice(0, 3).map((item) => locate(item)!);
    expect(new Set([a.district, b.district, c.district]).size).toBe(1);
    expect(b.lat).toBeGreaterThan(a.lat);
    expect(c.lat).toBeLessThan(a.lat);
    expect(locate(records[3])!.district).not.toBe(a.district);
    expect(a.area).toBe('12 BRONX');
  });

  it('returns null for records without coordinates', () => {
    expect(locate(records[4])).toBeNull();
  });
});

describe('assignAreasToTeams', () => {
  function totals(result: Map<string, number>, loads: Map<string, number>) {
    const sums = new Map<number, number>();
    for (const [area, teamId] of result) sums.set(teamId, (sums.get(teamId) ?? 0) + loads.get(area)!);
    return sums;
  }

  it('gives each team work in proportion to its active members', () => {
    const loads = new Map(Array.from({ length: 60 }, (_, i) => [`area-${i}`, 10 + (i % 7)]));
    const teams = [{ id: 1, members: 1 }, { id: 2, members: 3 }, { id: 3, members: 6 }];
    const sums = totals(assignAreasToTeams(loads, teams), loads);
    const total = [...loads.values()].reduce((a, b) => a + b, 0);

    for (const { id, members } of teams) {
      expect(Math.abs(sums.get(id)! / total - members / 10)).toBeLessThan(0.02);
    }
  });

  it('assigns every area to exactly one team and skips teams without members', () => {
    const loads = new Map([['a', 5], ['b', 3], ['c', 1]]);
    const result = assignAreasToTeams(loads, [{ id: 1, members: 2 }, { id: 2, members: 0 }]);

    expect([...result.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(new Set(result.values())).toEqual(new Set([1]));
  });

  it('accounts for work the teams already have', () => {
    const loads = new Map([['a', 10]]);
    const teams = [{ id: 1, members: 1 }, { id: 2, members: 1 }];

    expect(assignAreasToTeams(loads, teams, new Map([[1, 50]])).get('a')).toBe(2);
    expect(assignAreasToTeams(loads, teams, new Map([[2, 50]])).get('a')).toBe(1);
  });

  it('is deterministic and rejects an empty team list', () => {
    const loads = new Map([['a', 4], ['b', 4], ['c', 4]]);
    const teams = [{ id: 7, members: 2 }, { id: 3, members: 2 }];

    expect(assignAreasToTeams(loads, teams)).toEqual(assignAreasToTeams(loads, [...teams].reverse()));
    expect(() => assignAreasToTeams(loads, [])).toThrow();
  });
});

describe('helpers', () => {
  it('repairs double-encoded UTF-8 text', () => {
    expect(fixMojibake('Transportationâ\u0080\u0099s website')).toBe('Transportation’s website');
    expect(fixMojibake('plain text')).toBe('plain text');
  });

  it('shuffles deterministically for the same seed', () => {
    const items = Array.from({ length: 20 }, (_, i) => i);
    expect(seededShuffle(items, 7)).toEqual(seededShuffle(items, 7));
    expect(seededShuffle(items, 7)).not.toEqual(seededShuffle(items, 8));
    expect([...seededShuffle(items, 7)].sort((a, b) => a - b)).toEqual(items);
  });
});
