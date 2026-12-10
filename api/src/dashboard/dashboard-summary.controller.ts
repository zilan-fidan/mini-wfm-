import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role, Roles } from '../auth/decorators/roles.decorator';
import { DashboardSummaryService } from './dashboard-summary.service';

@ApiTags('dashboard')
@ApiBearerAuth('access-token')
@Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
@Controller('dashboard')
export class DashboardSummaryController {
  constructor(private readonly dashboard: DashboardSummaryService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Ana sayfanın ortak operasyon özetini getirir' })
  getSummary() {
    return this.dashboard.getSummary();
  }
}
