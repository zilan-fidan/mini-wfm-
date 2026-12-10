import { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ClientProxy } from '@nestjs/microservices';
import { Test } from '@nestjs/testing';
import { of, throwError } from 'rxjs';
import request from 'supertest';
import { Role } from '../src/auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../src/auth/guards/jwt-auth.guard';
import { RolesGuard } from '../src/auth/guards/roles.guard';
import { CorrelationContextService } from '../src/common/correlation/correlation-context.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { WORKFORCE_SERVICE } from '../src/constants';
import { MAX_ATTACHMENT_BYTES } from '../src/work-orders/attachments/attachment-file';
import { WorkOrderAttachmentsController } from '../src/work-orders/attachments/work-order-attachments.controller';

describe('İş emri dosya ekleri (HTTP)', () => {
  let app: INestApplication;
  const send = jest.fn();
  const jwt = new JwtService({ secret: 'work-order-attachment-test' });
  const viewerToken = jwt.sign({ id: 1, sessionVersion: 0 });
  const plannerToken = jwt.sign({ id: 2, sessionVersion: 0 });
  const path = '/api/work-orders/42/attachments';
  const pdf = Buffer.from('%PDF-1.7');

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [WorkOrderAttachmentsController],
      providers: [{ provide: WORKFORCE_SERVICE, useValue: { send } }],
    }).compile();
    const workforce = {
      send: (_pattern: string, id: number) => of({
        id, username: 'hesap', role: id === 1 ? Role.VIEWER : Role.PLANNER, isActive: true, sessionVersion: 0,
      }),
    } as unknown as ClientProxy;
    const reflector = module.get(Reflector);
    app = module.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalGuards(
      new JwtAuthGuard(jwt, reflector, new CorrelationContextService(), workforce),
      new RolesGuard(reflector),
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  beforeEach(() => send.mockReset());
  afterAll(() => app.close());

  const post = () => request(app.getHttpServer()).post(path).auth(plannerToken, { type: 'bearer' });

  it('tam 5 MiB kabul eder', async () => {
    const bytes = Buffer.alloc(MAX_ATTACHMENT_BYTES);
    pdf.copy(bytes);
    send.mockReturnValue(of({ id: 3, sizeBytes: bytes.length }));
    await post().attach('file', bytes, 'sinir.pdf').expect(201, { id: 3, sizeBytes: bytes.length });
    const [pattern, payload] = send.mock.calls[0];
    expect(pattern).toBe('createWorkOrderAttachment');
    expect(payload).toMatchObject({ workOrderId: 42, originalName: 'sinir.pdf', mimeType: 'application/pdf' });
    expect(Buffer.from(payload.contentBase64, 'base64')).toEqual(bytes);
  });

  it.each([MAX_ATTACHMENT_BYTES + 1, Math.ceil(MAX_ATTACHMENT_BYTES * 1.04)])(
    '%d baytlık dosyayı 400 ile reddeder', async (length) => {
      await post().attach('file', Buffer.alloc(length), 'buyuk.jpg')
        .expect(400, { statusCode: 400, message: 'Dosya en fazla 5 MB olabilir' });
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['fatura.pdf', Buffer.from([0x4d, 0x5a])],
    ['metin.png', Buffer.from('metin')],
  ])('%s içeriğini reddeder', async (name, bytes) => {
    await post().attach('file', bytes, name)
      .expect(400, { statusCode: 400, message: 'Desteklenmeyen dosya türü' });
    expect(send).not.toHaveBeenCalled();
  });

  it('JPEG imzalı PNG adlı eki JPEG olarak iletir', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff]);
    send.mockReturnValue(of({ id: 3, mimeType: 'image/jpeg' }));
    await post().attach('file', bytes, { filename: 'resim.png', contentType: 'image/png' }).expect(201);
    expect(send).toHaveBeenCalledWith('createWorkOrderAttachment', {
      workOrderId: 42, originalName: 'resim.png', mimeType: 'image/jpeg', contentBase64: bytes.toString('base64'),
    });
  });

  it('file alanı yoksa 400 döner', async () => {
    await post().expect(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('viewer yükleyemez veya silemez', async () => {
    await request(app.getHttpServer()).post(path).auth(viewerToken, { type: 'bearer' })
      .attach('file', pdf, 'belge.pdf').expect(403);
    await request(app.getHttpServer()).delete(`${path}/3`).auth(viewerToken, { type: 'bearer' }).expect(403);
    expect(send).not.toHaveBeenCalled();
  });

  it('viewer listeleyebilir ve kayıtlı türle dosyayı indirebilir', async () => {
    const result = [{ id: 3, originalName: 'çağrı.pdf' }];
    send.mockReturnValueOnce(of(result));
    await request(app.getHttpServer()).get(path).auth(viewerToken, { type: 'bearer' }).expect(200, result);
    send.mockReturnValueOnce(of({
      originalName: 'çağrı.pdf', mimeType: 'application/pdf', contentBase64: pdf.toString('base64'),
    }));
    const download = await request(app.getHttpServer()).get(`${path}/3/download`)
      .auth(viewerToken, { type: 'bearer' })
      .expect('Content-Type', 'application/pdf')
      .expect('Content-Disposition', /attachment; filename="[^"]+"; filename\*=UTF-8''%C3%A7a%C4%9Fr%C4%B1.pdf/)
      .expect('X-Content-Type-Options', 'nosniff')
      .expect(200);
    expect(download.body).toEqual(pdf);
  });

  it('silme başarılıysa boş 204 döner', async () => {
    send.mockReturnValue(of(null));
    await request(app.getHttpServer()).delete(`${path}/3`).auth(plannerToken, { type: 'bearer' }).expect(204, '');
    expect(send).toHaveBeenCalledWith('deleteWorkOrderAttachment', { workOrderId: 42, attachmentId: 3 });
  });

  it('11. ek için 409 ve mesajı korur', async () => {
    const error = { statusCode: 409, message: 'Bir iş emrine en fazla 10 dosya eklenebilir' };
    send.mockReturnValue(throwError(() => error));
    await post().attach('file', pdf, 'belge.pdf').expect(409, error);
  });
});
