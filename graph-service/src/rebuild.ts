import { ClientProxyFactory, Transport } from '@nestjs/microservices';
import neo4j from 'neo4j-driver';
import { firstValueFrom, timeout } from 'rxjs';
import { loadConfig } from './config';
import type { GraphSnapshot } from './graph-event';
import { GraphProjection } from './graph-projection';

async function main() {
  const config = loadConfig();
  const driver = neo4j.driver(config.NEO4J_URI, neo4j.auth.basic(config.NEO4J_USER, config.NEO4J_PASSWORD));
  const workforce = ClientProxyFactory.create({
    transport: Transport.TCP, options: { host: config.WORKFORCE_SERVICE_HOST, port: config.WORKFORCE_SERVICE_PORT },
  });
  try {
    const graph = new GraphProjection(driver);
    await graph.connect();
    const count = await graph.rebuild(() => firstValueFrom(
      workforce.send<GraphSnapshot>('exportInventoryGraph', {}).pipe(timeout(30000)),
    ));
    console.log(`Graf yeniden oluşturuldu: ${count} kaynak kaydı işlendi.`);
  } finally {
    await workforce.close();
    await driver.close();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
