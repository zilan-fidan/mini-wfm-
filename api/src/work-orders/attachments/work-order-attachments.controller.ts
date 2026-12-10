import {BadRequestException, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, ParseIntPipe,Post, Res, StreamableFile, UploadedFile, UseInterceptors,} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {ApiBearerAuth, ApiBody, ApiConsumes, ApiOkResponse, ApiOperation, ApiProduces, ApiTags,} from '@nestjs/swagger';
import type { Response } from 'express';
import { firstValueFrom } from 'rxjs';
import { Role, Roles } from '../../auth/decorators/roles.decorator';
import { WORKFORCE_SERVICE } from '../../constants';
import { attachmentDisposition, ATTACHMENT_SIZE_ERROR, detectAttachmentMimeType, MAX_ATTACHMENT_BYTES,} from './attachment-file';
import { AttachmentUploadInterceptor } from './attachment-upload.interceptor';

type MemoryFile = { originalname: string; buffer: Buffer };
type Download = { originalName: string; mimeType: string; contentBase64: string };

@ApiTags('work-orders')
@ApiBearerAuth('access-token')
@Controller('work-orders/:id/attachments')
export class WorkOrderAttachmentsController {
  constructor(@Inject(WORKFORCE_SERVICE) private readonly client: ClientProxy) {}

  @Post()
  @Roles(Role.ADMIN, Role.PLANNER)
  @UseInterceptors(AttachmentUploadInterceptor)
  @ApiOperation({ summary: 'İş emrine JPEG, PNG veya PDF ekler' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  upload(@Param('id', ParseIntPipe) workOrderId: number, @UploadedFile() file?: MemoryFile) {
    if (!file) throw new BadRequestException('file alanında bir dosya zorunludur');
    if (file.buffer.length > MAX_ATTACHMENT_BYTES) throw new BadRequestException(ATTACHMENT_SIZE_ERROR);
    const mimeType = detectAttachmentMimeType(file.buffer);
    if (!mimeType) throw new BadRequestException('Desteklenmeyen dosya türü');

    return this.client.send('createWorkOrderAttachment', {
      workOrderId,
      originalName: file.originalname,
      mimeType,
      contentBase64: file.buffer.toString('base64'),
    });
  }

  @Get()
  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @ApiOperation({ summary: 'İş emrinin dosya eklerini listeler' })
  list(@Param('id', ParseIntPipe) workOrderId: number) {
    return this.client.send('listWorkOrderAttachments', { workOrderId });
  }

  @Get(':attachmentId/download')
  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @ApiOperation({ summary: 'Dosya ekini indirir' })
  @ApiProduces('image/jpeg', 'image/png', 'application/pdf')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @Param('id', ParseIntPipe) workOrderId: number,
    @Param('attachmentId', ParseIntPipe) attachmentId: number,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await firstValueFrom(this.client.send<Download>(
      'downloadWorkOrderAttachment', { workOrderId, attachmentId },
    ));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(Buffer.from(result.contentBase64, 'base64'), {
      type: result.mimeType,
      disposition: attachmentDisposition(result.originalName),
    });
  }

  @Delete(':attachmentId')
  @Roles(Role.ADMIN, Role.PLANNER)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Dosya ekini yükleyen hesap veya admin yetkisiyle siler' })
  remove(
    @Param('id', ParseIntPipe) workOrderId: number,
    @Param('attachmentId', ParseIntPipe) attachmentId: number,
  ) {
    return this.client.send('deleteWorkOrderAttachment', { workOrderId, attachmentId });
  }
}
