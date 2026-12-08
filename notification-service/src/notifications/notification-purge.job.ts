import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NOTIFICATION_TIME_ZONE, NotificationsService } from './notifications.service';

@Injectable()
export class NotificationPurgeJob {
  constructor(private readonly notifications: NotificationsService) {}
// İstanbul saatiyle her gece 03:00’te çalışan job 
  @Cron('0 3 * * *', { name: 'purgeOldNotifications', timeZone: NOTIFICATION_TIME_ZONE })
  purgeOldNotifications() {
    return this.notifications.purgeOldNotifications();
  }
}
