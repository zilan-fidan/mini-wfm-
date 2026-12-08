import {  Controller, Get, HttpCode, HttpStatus, Inject, Param,ParseIntPipe, Patch, Post, Query,} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import type { JwtPayload } from '../auth/types/jwt-payload.type';
import { NOTIFICATION_SERVICE } from '../constants';
import { ListAccountNotificationsQueryDto } from './dto/list-account-notifications-query.dto';

@ApiTags('me/notifications')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller('me/notifications')
export class MeNotificationsController {
  constructor(@Inject(NOTIFICATION_SERVICE) private readonly client: ClientProxy) {}

  @Get()
  findAll(
    @CurrentUser() user: JwtPayload,
    @Query() { page, unreadOnly }: ListAccountNotificationsQueryDto,
  ) {
    return this.client.send('findAccountNotifications', { accountId: user.id, page, unreadOnly });
  }

  @Get('unread-count')
  countUnread(@CurrentUser() user: JwtPayload) {
    return this.client.send('countUnreadAccountNotifications', { accountId: user.id });
  }

  @Patch(':id/read')
  markRead(@CurrentUser() user: JwtPayload, @Param('id', ParseIntPipe) id: number) {
    return this.client.send('markAccountNotificationRead', { accountId: user.id, id });
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  markAllRead(@CurrentUser() user: JwtPayload) {
    return this.client.send('markAllAccountNotificationsRead', { accountId: user.id });
  }
}
