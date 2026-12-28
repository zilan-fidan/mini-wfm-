import { BadRequestException } from '@nestjs/common';
import { InventoryIdPipe } from './inventory-id.pipe';

describe('InventoryIdPipe', () => {
  const pipe = new InventoryIdPipe();

  it.each(['0', '-1', '2147483648', '1.5', '1e2'])('%s değerini 400 ile reddeder', (value) => {
    expect(() => pipe.transform(value)).toThrow(BadRequestException);
  });

  it.each([['1', 1], ['2147483647', 2147483647]])('%s değerini kabul eder', (value, id) => {
    expect(pipe.transform(value)).toBe(id);
  });
});
