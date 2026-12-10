import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, ParseIntPipe, Patch, Post, Query,} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../constants';
import { ListWorkOrderCommentsQueryDto, WorkOrderCommentBodyDto } from './dto/work-order-comment.dto';

@ApiTags('work-orders')
@ApiBearerAuth('access-token')
@Controller('work-orders/:id/comments')
export class WorkOrderCommentsController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Get()
  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @ApiOperation({ summary: 'Yorumları eskiden yeniye ve sayfalı listeler' })
  list(@Param('id', ParseIntPipe) workOrderId: number, @Query() query: ListWorkOrderCommentsQueryDto) {
    return this.client.send('listWorkOrderComments', { workOrderId, ...query });
  }

  @Post()
  @Roles(Role.ADMIN, Role.PLANNER)
  @ApiOperation({ summary: 'İş emrine yorum ekler' })
  create(@Param('id', ParseIntPipe) workOrderId: number, @Body() dto: WorkOrderCommentBodyDto) {
    return this.client.send('createWorkOrderComment', { workOrderId, body: dto.body });
  }

  @Patch(':commentId')
  @Roles(Role.ADMIN, Role.PLANNER)
  @ApiOperation({ summary: 'Yazanın ilk 15 dakika içinde yorumunu düzenlemesini sağlar' })
  update(
    @Param('id', ParseIntPipe) workOrderId: number,
    @Param('commentId', ParseIntPipe) commentId: number,
    @Body() dto: WorkOrderCommentBodyDto,
  ) {
    return this.client.send('updateWorkOrderComment', { workOrderId, commentId, body: dto.body });
  }

  @Delete(':commentId')
  @Roles(Role.ADMIN, Role.PLANNER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Yorumu yazar veya admin yetkisiyle siler' })
  remove(
    @Param('id', ParseIntPipe) workOrderId: number,
    @Param('commentId', ParseIntPipe) commentId: number,
  ) {
    return this.client.send('deleteWorkOrderComment', { workOrderId, commentId });
  }
}
