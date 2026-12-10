import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { of } from 'rxjs';
import { AuthService } from './auth.service';
import { WORKFORCE_SERVICE } from '../constants';

describe('AuthService', () => {
  let service: AuthService;
  const signAsync = jest.fn();
  const send = jest.fn();

  beforeEach(async () => {
    jest.resetAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: JwtService, useValue: { signAsync } },
        { provide: ConfigService, useValue: { get: jest.fn().mockReturnValue('1h') } },
        { provide: WORKFORCE_SERVICE, useValue: { send } },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
  it('oturum sürümünü JWT içine ekler ve giriş yanıtındaki kullanıcıdan çıkarır', async () => {
    const user = { id: 1, username: 'admin', role: 'ADMIN' };
    send.mockReturnValue(of({ ...user, sessionVersion: 3 }));
    signAsync.mockResolvedValue('signed-token');

    const result = await service.login({ username: user.username, password: 'test-parola' });

    expect(signAsync).toHaveBeenCalledWith({ ...user, sessionVersion: 3 }, { expiresIn: '1h' });
    expect(result).toEqual({ accessToken: 'signed-token', expiresIn: 3600, user });
  });
});
