import 'reflect-metadata';
import dataSource from './data-source';
import { Notification } from './notifications/entities/notification.entity';
import { NotificationsService } from './notifications/notifications.service';

async function main() {
  await dataSource.initialize();
  try {
    await new NotificationsService(dataSource.getRepository(Notification)).purgeOldNotifications();
  } finally {
    await dataSource.destroy();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
