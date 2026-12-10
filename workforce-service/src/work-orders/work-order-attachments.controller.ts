import { Controller, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MessagePattern, Payload, RpcException } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, open, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { CorrelationContextService } from '../common/correlation/correlation-context.service';
import type { WorkforceEnv } from '../config/env.validation';
import { workOrderNotFound } from './constants/work-order-errors';
import { ATTACHMENT_MIME_TYPES, WorkOrderAttachment, type AttachmentMimeType } from './entities/work-order-attachment.entity';
import { WorkOrderAttachmentsService } from './work-order-attachments.service';

const MAX_ATTACHMENTS = 10;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4;
const STORED_NAME_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AttachmentUpload = {
  workOrderId: number;
  originalName: string;
  mimeType: AttachmentMimeType;
  contentBase64: string;
};

const attachmentNotFound = () => new RpcException({ statusCode: 404, message: 'Dosya eki bulunamadı' });

function toResponse({ id, workOrderId, uploadedById, originalName, mimeType, sizeBytes, createdAt }: WorkOrderAttachment) {
  return { id, workOrderId, uploadedById, originalName, mimeType, sizeBytes, createdAt };
}

type AttachmentTarget = { workOrderId: number; attachmentId: number };

function validateId(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
    throw new RpcException({ statusCode: 400, message: 'Geçersiz iş emri veya dosya eki kimliği' });
  }
  return id;
}

@Controller()
export class WorkOrderAttachmentsController implements OnModuleInit {
  private readonly logger = new Logger(WorkOrderAttachmentsController.name);
  private readonly directory: string;

  constructor(
    private readonly attachments: WorkOrderAttachmentsService,
    private readonly correlation: CorrelationContextService,
    config: ConfigService<WorkforceEnv, true>,
  ) {
    this.directory = resolve(config.get('WORK_ORDER_ATTACHMENTS_DIR', { infer: true }));
  }

  async onModuleInit() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await access(this.directory, constants.W_OK | constants.X_OK);
  }

  @MessagePattern('listWorkOrderAttachments')
  async list(@Payload() { workOrderId }: Pick<AttachmentTarget, 'workOrderId'>) {
    validateId(workOrderId);
    if (!(await this.attachments.workOrderExists(workOrderId))) throw workOrderNotFound();
    const records = await this.attachments.list(workOrderId);
    return records.map(toResponse);
  }

  @MessagePattern('createWorkOrderAttachment')
  async create(@Payload() upload: AttachmentUpload) {
    validateId(upload.workOrderId);
    const actor = this.getMutationActor();
    const { workOrderId, mimeType, contentBase64 } = upload;
    if (!ATTACHMENT_MIME_TYPES.includes(mimeType)) {
      throw new RpcException({ statusCode: 400, message: 'Desteklenmeyen dosya türü' });
    }
    if (typeof contentBase64 !== 'string' || !contentBase64.length) {
      throw new RpcException({ statusCode: 400, message: 'Geçersiz dosya içeriği' });
    }
    if (contentBase64.length > MAX_BASE64_LENGTH) {
      throw new RpcException({ statusCode: 400, message: 'Dosya en fazla 5 MB olabilir' });
    }
    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.length > MAX_ATTACHMENT_BYTES) {
      throw new RpcException({ statusCode: 400, message: 'Dosya en fazla 5 MB olabilir' });
    }
    if (!bytes.length || bytes.toString('base64') !== contentBase64) {
      throw new RpcException({ statusCode: 400, message: 'Geçersiz dosya içeriği' });
    }

    if (typeof upload.originalName !== 'string') {
      throw new RpcException({ statusCode: 400, message: 'Geçersiz dosya adı' });
    }
    const originalName =
      Array.from(upload.originalName.replace(/[\x00-\x1f\x7f-\x9f]/g, '_').trim()).slice(0, 255).join('') || 'dosya';
    const storedName = randomUUID();
    const filePath = this.storagePath(storedName);
    let fileCreated = false;
    try {
      return await this.attachments.transaction(async (manager) => {
        // Aynı iş emrine yapılan yüklemeler 10 dosyalık sınırı birlikte aşamaz.
        if (!(await this.attachments.lockWorkOrder(manager, workOrderId))) throw workOrderNotFound();
        const count = await this.attachments.count(manager, workOrderId);
        if (count >= MAX_ATTACHMENTS) {
          throw new RpcException({ statusCode: 409, message: 'Bir iş emrine en fazla 10 dosya eklenebilir' });
        }

        const file = await open(filePath, 'wx', 0o600);
        fileCreated = true;
        try {
          await file.writeFile(bytes);
          await file.sync();
        } finally {
          await file.close();
        }

        const attachment = await this.attachments.insert(manager, {
          workOrderId, uploadedById: actor.id, originalName, storedName, mimeType, sizeBytes: bytes.length,
        });
        return toResponse(attachment);
      });
    } catch (error) {
      if (fileCreated) await this.removeFile(filePath, storedName);
      throw error;
    }
  }

  @MessagePattern('downloadWorkOrderAttachment')
  async download(@Payload() { workOrderId, attachmentId }: AttachmentTarget) {
    const attachment = await this.attachments.find(validateId(workOrderId), validateId(attachmentId));
    if (!attachment) throw attachmentNotFound();

    try {
      const file = await open(this.storagePath(attachment.storedName), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size !== attachment.sizeBytes || stat.size > MAX_ATTACHMENT_BYTES) {
          throw new Error('Dosya bilgileri diskle uyuşmuyor');
        }
        const bytes = await file.readFile();
        return {
          originalName: attachment.originalName,
          mimeType: attachment.mimeType,
          contentBase64: bytes.toString('base64'),
        };
      } finally {
        await file.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      this.logger.warn(`Dosya eki diskte bulunamadı attachmentId=${attachmentId}`);
      throw attachmentNotFound();
    }
  }

  @MessagePattern('deleteWorkOrderAttachment')
  async remove(@Payload() { workOrderId, attachmentId }: AttachmentTarget) {
    validateId(workOrderId);
    validateId(attachmentId);
    const actor = this.getMutationActor();
    const storedName = await this.attachments.transaction(async (manager) => {
      const attachment = await this.attachments.findForUpdate(manager, workOrderId, attachmentId);
      if (!attachment) throw attachmentNotFound();
      if (actor.role !== 'ADMIN' && attachment.uploadedById !== actor.id) {
        throw new RpcException({ statusCode: 403, message: 'Bu dosya ekini silme yetkiniz yok' });
      }
      await this.attachments.remove(manager, workOrderId, attachmentId);
      return attachment.storedName;
    });

    await this.removeFile(this.storagePath(storedName), storedName);
    return null;
  }

  private storagePath(storedName: string) {
    if (!STORED_NAME_PATTERN.test(storedName)) throw new Error('Geçersiz saklama kimliği');
    return join(this.directory, storedName);
  }

  private async removeFile(filePath: string, storedName: string) {
    try {
      await unlink(filePath);
    } catch (error) {
      this.logger.error(`Dosya eki silinemedi storedName=${storedName}`, error);
    }
  }

  private getMutationActor() {
    const actor = this.correlation.getActor();
    if (!actor) {
      throw new RpcException({ statusCode: 401, message: 'İşlemi gerçekleştiren hesap doğrulanamadı' });
    }
    if (actor.role !== 'ADMIN' && actor.role !== 'PLANNER') {
      throw new RpcException({ statusCode: 403, message: 'Bu işlem için yetkiniz yok' });
    }
    return actor;
  }
}
