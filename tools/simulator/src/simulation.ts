import { setTimeout } from 'node:timers/promises';
import type { SimulatorApi, Target } from './api.ts';
import { haversineM, type Position } from './haversine.ts';
import { moveToward } from './move.ts';

const SPEED_M_PER_MS = 30_000 / 3_600_000;
const WAIT_MS = 30_000;

type Worker = {
  id: number;
  position: Position;
  target: Target;
  waitUntil: number | null;
};

type Options = {
  count: number;
  intervalMs: number;
  log?: (message: string) => void;
};

function pick(targets: Target[]): Target {
  return targets[Math.floor(Math.random() * targets.length)];
}

function differentTarget(targets: Target[], previousId: number): Target {
  return pick(targets.filter(({ id }) => id !== previousId));
}

function spawn(id: number, targets: Target[]): Worker {
  const origin = pick(targets);
  const target = differentTarget(targets, origin.id);
  const offsetM = Math.min(100, haversineM(origin.location, target.location) / 4) * Math.random();
  const { position } = moveToward(origin.location, target.location, offsetM);
  return { id, position, target, waitUntil: null };
}

export function advanceWorker(worker: Worker, targets: Target[], previousTick: number, now: number): Worker {
  const { waitUntil } = worker;
  if (waitUntil !== null && now < waitUntil) return worker;

  const target = waitUntil === null ? worker.target : differentTarget(targets, worker.target.id);
  const elapsedMs = now - Math.max(previousTick, waitUntil ?? previousTick);
  const { position, arrived } = moveToward(worker.position, target.location, elapsedMs * SPEED_M_PER_MS);
  return { ...worker, position, target, waitUntil: arrived ? now + WAIT_MS : null };
}

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function runSimulation(api: SimulatorApi, { count, intervalMs, log = console.log }: Options, signal: AbortSignal) {
  let workers: Worker[] = [];
  let targets: Target[] = [];
  let previousTick = performance.now();

  while (!signal.aborted) {
    const started = performance.now();
    if (workers.length) workers = workers.map((worker) => advanceWorker(worker, targets, previousTick, started));
    previousTick = started;

    try {
      await api.login(signal);
      if (!workers.length) {
        const [ids, availableTargets] = await Promise.all([
          api.loadWorkers(count, signal),
          api.loadTargets(signal),
        ]);
        targets = availableTargets;
        if (!ids.length || targets.length < 2) {
          throw new Error('En az bir aktif personel ve iki konumlu açık iş emri gerekli');
        }
        workers = ids.map((id) => spawn(id, targets));
        previousTick = performance.now();
        log(`Simülasyon başladı: ${workers.length}/${count} aktif personel, ${targets.length} iş emri`);
      }

      const recordedAt = new Date().toISOString();
      let sent = 0;
      await Promise.all(workers.map(async ({ id, position }) => {
        try {
          await api.sendLocation(id, position, recordedAt, signal);
          sent++;
        } catch (error) {
          if (!signal.aborted) log(`Personel ${id} konumu gönderilemedi: ${messageOf(error)}`);
        }
      }));
      if (!signal.aborted) log(`Konum gönderimi: ${sent}/${workers.length}`);
    } catch (error) {
      if (!signal.aborted) log(`Tur tamamlanamadı, yeniden denenecek: ${messageOf(error)}`);
    }

    try {
      await setTimeout(Math.max(0, intervalMs - (performance.now() - started)), undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}
