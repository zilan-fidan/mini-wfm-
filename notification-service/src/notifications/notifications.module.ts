import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationPurgeJob } from './notification-purge.job';
import { Notification } from './entities/notification.entity';
import { NotificationEventsController } from './notification-events.controller';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  imports: [TypeOrmModule.forFeature([Notification])],
  controllers: [NotificationEventsController, NotificationsController],
  providers: [NotificationsService, NotificationPurgeJob],
})
export class NotificationsModule {}
