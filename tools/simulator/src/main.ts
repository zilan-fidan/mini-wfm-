import { parseArgs } from 'node:util';
import { SimulatorApi } from './api.ts';
import { runSimulation } from './simulation.ts';

const USAGE = 'pnpm simulate [--count 20] [--interval 10] (aralık saniye)';

async function main() {
  const { values } = parseArgs({
    options: {
      count: { type: 'string', default: '20' },
      interval: { type: 'string', default: '10' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }

  const count = Number(values.count);
  const intervalMs = Number(values.interval) * 1000;
  if (!Number.isSafeInteger(count) || count < 1) throw new Error('--count pozitif bir tam sayı olmalı');
  if (!Number.isFinite(intervalMs) || intervalMs < 1 || intervalMs > 2_147_483_647) {
    throw new Error('--interval 0,001 ile 2147483,647 saniye arasında olmalı');
  }

  const { SIMULATOR_API_URL, SIMULATOR_ADMIN_USERNAME, SIMULATOR_ADMIN_PASSWORD } = process.env;
  if (!SIMULATOR_API_URL || !SIMULATOR_ADMIN_USERNAME?.trim() || !SIMULATOR_ADMIN_PASSWORD) {
    throw new Error('SIMULATOR_API_URL, SIMULATOR_ADMIN_USERNAME ve SIMULATOR_ADMIN_PASSWORD gerekli');
  }
  const baseUrl = URL.parse(SIMULATOR_API_URL);
  if (!baseUrl || !['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password ||
      baseUrl.search || baseUrl.hash) {
    throw new Error('SIMULATOR_API_URL geçerli bir HTTP(S) API adresi olmalı');
  }
  baseUrl.pathname = baseUrl.pathname === '/' ? '/api/' : baseUrl.pathname.replace(/\/?$/, '/');

  const api = new SimulatorApi({
    baseUrl,
    username: SIMULATOR_ADMIN_USERNAME.trim(),
    password: SIMULATOR_ADMIN_PASSWORD,
  });
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await runSimulation(api, { count, intervalMs }, shutdown.signal);
    console.log('Simülatör durduruldu.');
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
