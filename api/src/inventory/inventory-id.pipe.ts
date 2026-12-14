import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';

@Injectable()
export class InventoryIdPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const id = Number(value);
    if (!/^\d+$/.test(value) || !Number.isInteger(id) || id < 1 || id > 2147483647) {
      throw new BadRequestException('Kimlik 1 ile 2147483647 arasında bir tam sayı olmalıdır');
    }
    return id;
  }
}
