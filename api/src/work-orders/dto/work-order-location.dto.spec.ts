import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { CreateWorkOrderDto } from './create-work-order.dto';
import { UpdateWorkOrderDto } from './update-work-order.dto';

describe('İş emri konumu', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true });
  const create = (fields: object) =>
    pipe.transform(
      { title: 'Saha kontrolü', dueAt: '2027-01-01T09:00:00Z', ...fields },
      { type: 'body', metatype: CreateWorkOrderDto },
    );
  const update = (fields: object) =>
    pipe.transform({ version: 1, ...fields }, { type: 'body', metatype: UpdateWorkOrderDto });

  it('oluşturmada konum ve adres isteğe bağlıdır', async () => {
    const dto = await create({});
    expect(dto.location).toBeUndefined();
    expect(dto.address).toBeUndefined();
  });

  it.each([
    { lat: 41.0370, lng: 28.9857 },
    { lat: 42.2, lng: 44.9 },
    { lat: 35.8, lng: 25.6 },
    { lat: 41.12345678, lng: 29 },
  ])('geçerli konumu kabul eder (%j)', async (location) => {
    await expect(create({ location })).resolves.toMatchObject({ location });
    await expect(update({ location })).resolves.toMatchObject({ location });
  });

  it('Taksim koordinatları ters gönderildiğinde 400 döner', async () => {
    for (const validate of [create, update]) {
      await expect(validate({ location: { lat: 28.9857, lng: 41.0370 } })).rejects.toMatchObject({
        status: 400,
        response: { message: ['Konum Türkiye sınırları dışında'] },
      });
    }
  });

  it('güncellemede null ile konum ve adres kaldırılabilir', async () => {
    await expect(update({ location: null, address: null })).resolves.toMatchObject({
      location: null,
      address: null,
    });
  });

  it.each([
    {},
    { lat: 41 },
    { lat: 91, lng: 29 },
    { lat: 41, lng: -181 },
    { lat: '41', lng: 29 },
    { lat: Infinity, lng: 29 },
    { lat: 42.20000001, lng: 29 },
    [{ lat: 41, lng: 29 }],
  ])('geçersiz konumu reddeder (%j)', async (location) => {
    await expect(update({ location })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('adresi en fazla 300 karakterle sınırlar', async () => {
    const address = 'a'.repeat(300);
    await expect(create({ address })).resolves.toMatchObject({ address });
    await expect(update({ address: address + 'a' })).rejects.toBeInstanceOf(BadRequestException);
  });
});
