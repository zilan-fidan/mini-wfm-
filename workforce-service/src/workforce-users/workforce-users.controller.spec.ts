
import { HttpStatus } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { Test, TestingModule } from '@nestjs/testing';

import { WorkforceUsersController } from './workforce-users.controller';
import { WorkforceUsersService } from './workforce-users.service';
import { WorkforceUser } from './entities/workforce-user.entity';
import { Team } from '../teams/entities/team.entity';

const team = {
  id: 1,
  name: 'Destek',
  description: 'Müşteri destek ekibi',
  isActive: true,
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
} as Team;

const makeUser = (
  overrides: Partial<WorkforceUser> = {},
): WorkforceUser =>
  ({
    id: 10,
    firstname: 'Zilan',
    lastname: 'Fidan',
    registrationNumber: 'S-001',
    phone: null,
    isActive: true,
    teamId: null,
    team: null,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  }) as WorkforceUser;

describe('WorkforceUsersController', () => {
  let controller: WorkforceUsersController;

  let service: jest.Mocked<
    Pick<
      WorkforceUsersService,
      'findAll' | 'findOne' | 'remove'
    >
  >;

  beforeEach(async () => {
    jest.clearAllMocks();

    service = {
      findAll: jest.fn(),
      findOne: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule =
      await Test.createTestingModule({
        controllers: [WorkforceUsersController],
        providers: [
          {
            provide: WorkforceUsersService,
            useValue: service,
          },
        ],
      }).compile();

    controller = module.get<WorkforceUsersController>(
      WorkforceUsersController,
    );
  });

  // ==========================================
  // 1. PERSONEL LİSTELEME
  // ==========================================

  describe('personel listesi (findAllWorkforceUsers)', () => {
    it('her kayıtta ekip { id, name } ya da null olarak döner', async () => {
      service.findAll.mockResolvedValue({
        data: [
          makeUser({ id: 10, teamId: 1, team }),
          makeUser({ id: 11 }),
        ],
        total: 2,
        page: 1,
        limit: 10,
      });

      const result = await controller.findAll({
        page: 1,
        limit: 10,
      });

      expect(result.total).toBe(2);
      expect(result.data[0].team).toEqual({
        id: 1,
        name: 'Destek',
      });
      expect(result.data[1].team).toBeNull();
    });
  });

  // ==========================================
  // 2. PERSONEL DETAYI
  // ==========================================

  describe('personel detayı (findOneWorkforceUser)', () => {
    it('ekip { id, name } olarak döner', async () => {
      service.findOne.mockResolvedValue(
        makeUser({ teamId: 1, team }),
      );

      const result = await controller.findOne(10);

      expect(result.team).toEqual({
        id: 1,
        name: 'Destek',
      });
    });

    it('ekipsiz personelde ekip null döner', async () => {
      service.findOne.mockResolvedValue(makeUser());

      const result = await controller.findOne(10);

      expect(result.team).toBeNull();
    });

    it('personel yoksa 404 döner', async () => {
      service.findOne.mockResolvedValue(null);

      const error = await controller
        .findOne(99)
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(RpcException);

      expect((error as RpcException).getError()).toEqual({
        statusCode: HttpStatus.NOT_FOUND,
        message: 'Personel bulunamadı',
      });
    });
  });

  // ==========================================
  // 3. PERSONEL SİLME - B12
  // ==========================================

  describe('personel silme (removeWorkforceUser) - B12', () => {
    // Vardiya → izin → son aktif üye kuralları serviste personel kilidi altında uygulanır;
    // gerçek PostgreSQL ile workforce-user-delete.integration.spec.ts dosyasında test edilir.
    it('personel yoksa 404 döner ve silmeye geçmez', async () => {
      service.findOne.mockResolvedValue(null);

      const error = await controller.remove(10).catch((e: unknown) => e);

      expect((error as RpcException).getError()).toEqual({
        statusCode: HttpStatus.NOT_FOUND,
        message: 'Personel bulunamadı',
      });
      expect(service.remove).not.toHaveBeenCalled();
    });

    it('personel varsa silme işlemini servise devreder', async () => {
      const user = makeUser();
      service.findOne.mockResolvedValue(user);

      await controller.remove(10);

      expect(service.remove).toHaveBeenCalledWith(user);
    });

    it('servisin iş kuralı hatasını (409) olduğu gibi iletir', async () => {
      service.findOne.mockResolvedValue(makeUser());
      service.remove.mockRejectedValue(new RpcException({
        statusCode: HttpStatus.CONFLICT,
        message: 'Vardiyası bulunan personel silinemez',
      }));

      const error = await controller.remove(10).catch((e: unknown) => e);

      expect((error as RpcException).getError()).toEqual({
        statusCode: HttpStatus.CONFLICT,
        message: 'Vardiyası bulunan personel silinemez',
      });
    });
  });
});
