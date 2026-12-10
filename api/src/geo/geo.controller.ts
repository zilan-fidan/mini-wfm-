import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import {ApiBearerAuth,ApiOperation, ApiQuery,ApiTags,} from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { GeocodeService } from './geocode.service';

@ApiTags('geo')
@ApiBearerAuth('access-token')
@Controller('geo')
export class GeoController {
  constructor(private readonly geocode: GeocodeService) {}

  @Get('geocode')
  @Roles(Role.ADMIN, Role.PLANNER)
  @ApiOperation({ summary: 'Türkiye içinde adres arar' })
  @ApiQuery({ name: 'q', type: String, minLength: 3, maxLength: 200 })
  search(@Query('q') input: unknown) {
    const query = typeof input === 'string' ? input.trim() : '';
    if (query.length < 3 || query.length > 200) {
      throw new BadRequestException(
        'Adres 3 ile 200 karakter arasında olmalıdır.',
      );
    }
    return this.geocode.search(query);
  }
}
