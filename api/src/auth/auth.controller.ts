import {Controller,Post,Get,Body,HttpCode,HttpStatus,UseGuards,} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { Public } from './decorators/public.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { Role, Roles } from './decorators/roles.decorator';
import type { JwtPayload } from './types/jwt-payload.type';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
  ) {} 

  // Token olmadan giriş yapılabilir.
  // Kaba kuvvet denemelerine karşı aynı IP'den dakikada en fazla LOGIN_THROTTLE_LIMIT istek kabul edilir.
  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  // Token sahibi kendi bilgilerini görüntüler; her rol erişebilir
  // (@Roles olmayan uçlar varsayılan olarak sadece ADMIN'e açık)
  @ApiBearerAuth('access-token')
  @Roles(Role.ADMIN, Role.PLANNER, Role.VIEWER)
  @Get('me')
  getMe(@CurrentUser() user: JwtPayload) {
    return {
      id: user.id,
      username: user.username,
      role: user.role,
    };
  }
}
