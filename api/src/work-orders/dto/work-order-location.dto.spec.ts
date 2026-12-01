import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateWorkOrderDto } from './create-work-order.dto';
import { UpdateWorkOrderDto } from './update-work-order.dto';

describe('İş emri konumu', () => {
  it('oluşturmada konum isteğe bağlıdır', async () => {
    const dto = plainToInstance(CreateWorkOrderDto, {
      title: 'Saha kontrolü',
      dueAt: '2027-01-01T09:00:00Z',
    });

    expect(await validate(dto)).toHaveLength(0);
  });

  it.each([null, { latitude: 0, longitude: 0 }])(
    'güncellemede %j geçerlidir',
    async (location) => {
      expect(await validate(plainToInstance(UpdateWorkOrderDto, { version: 1, location }))).toHaveLength(0);
    },
  );

  it.each([
    {},
    { latitude: 41 },
    { latitude: 91, longitude: 29 },
    { latitude: 41, longitude: -181 },
    { latitude: '41', longitude: 29 },
    [{ latitude: 41, longitude: 29 }],
  ])('geçersiz konumu reddeder (%j)', async (location) => {
    const errors = await validate(plainToInstance(UpdateWorkOrderDto, { version: 1, location }));
    expect(errors.map((error) => error.property)).toEqual(['location']);
  });
});
