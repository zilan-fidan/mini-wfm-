import { BadRequestException, CallHandler, ExecutionContext, Injectable, PayloadTooLargeException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ATTACHMENT_SIZE_ERROR, MAX_ATTACHMENT_BYTES } from './attachment-file';

@Injectable()
export class AttachmentUploadInterceptor extends FileInterceptor('file', {
  // Sınıra tam ulaşmak Multer'da limit olayı üretebilir. 5 MiB kabul edilir.
  limits: { fileSize: MAX_ATTACHMENT_BYTES + 1, files: 1, fields: 0 },
  defParamCharset: 'utf8',
}) {
  override async intercept(context: ExecutionContext, next: CallHandler) {
    try {
      return await super.intercept(context, next);
    } catch (error) {
      if (error instanceof PayloadTooLargeException) {
        throw new BadRequestException(ATTACHMENT_SIZE_ERROR);
      }
      throw error;
    }
  }
}
