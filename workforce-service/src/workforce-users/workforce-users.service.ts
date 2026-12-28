import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, QueryFailedError, Repository } from 'typeorm';
import { CreateWorkforceUserDto } from './dto/create-workforce-user.dto';
import { UpdateWorkforceUserDto } from './dto/update-workforce-user.dto';
import { WorkforceUser } from './entities/workforce-user.entity';
import { FindAllWorkforceUsersDto } from './dto/find-all-workforce-users.dto';
import { assertNotLastActiveMember, lockMemberWithTeam } from '../teams/team-integrity';
import { LeaveRequest } from '../leaves/leave-request.entity';
import { Shift } from '../shifts/entities/shift.entity';

const FOREIGN_KEY_VIOLATION = '23503';

export const WORKFORCE_USER_DELETE_MESSAGES = {
  hasShifts: 'Vardiyası bulunan personel silinemez',
  hasLeaves: 'İzin kaydı bulunan personel silinemez. Personeli kullanmayacaksanız pasife alabilirsiniz',
  // Yalnızca beklenmeyen bir FK ihlalinde kullanılır; bilinen kuralların mesajlarından bilinçli olarak farklıdır
  hasReferences: 'Personele bağlı kayıtlar bulunduğu için personel silinemez',
} as const;

const workforceUserNotFound = () =>
  new RpcException({ statusCode: HttpStatus.NOT_FOUND, message: 'Personel bulunamadı' });

const deleteConflict = (message: string) => new RpcException({ statusCode: HttpStatus.CONFLICT, message });

@Injectable()
export class WorkforceUsersService {
  private readonly logger = new Logger(WorkforceUsersService.name);

  constructor(
    @InjectRepository(WorkforceUser)
    private readonly workforceUserRepository: Repository<WorkforceUser>,
  ) {}


  async create(createWorkforceUserDto: CreateWorkforceUserDto): Promise<WorkforceUser> {
    const workforceUser = this.workforceUserRepository.create(createWorkforceUserDto);
    return await this.workforceUserRepository.save(workforceUser);
  }


  async findOne(id: number): Promise<WorkforceUser | null> {
    return await this.workforceUserRepository.findOne({
      where: { id },
      relations: { team: true },
    });
  }


  async findByRegistrationNumber(registrationNumber: string): Promise<WorkforceUser | null> {
    return await this.workforceUserRepository.findOne({
      where: { registrationNumber },
    });
  }


  async findAll(query: FindAllWorkforceUsersDto) {
    const { page = 1, limit = 10, search, isActive } = query;

    const where: FindOptionsWhere<WorkforceUser> = {};

    if (search) {
      where.firstname = ILike(`%${search}%`);
    }

    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    const [items, total] = await this.workforceUserRepository.findAndCount({
      where,
      relations: { team: true },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data: items, total, page, limit };
  }


  // Kilit sırası: ekip (FOR UPDATE) → personel. Pasife alma, ekibin son aktif üyesini düşürmemeli.
  async update(workforceUser: WorkforceUser, updateWorkforceUserDto: UpdateWorkforceUserDto): Promise<WorkforceUser> {
    await this.workforceUserRepository.manager.transaction(async (manager) => {
      const locked = await lockMemberWithTeam(manager, workforceUser.id);
      if (!locked) throw workforceUserNotFound();

      if (updateWorkforceUserDto.isActive === false) {
        await assertNotLastActiveMember(manager, locked.member, 'pasife alınamaz');
      }
      await manager.getRepository(WorkforceUser).save(Object.assign(locked.member, updateWorkforceUserDto));
    });

    // Yanıtta ekip { id, name } olarak döner
    const updated = await this.findOne(workforceUser.id);
    if (!updated) throw workforceUserNotFound();
    return updated;
  }


  /**
   * Personel silme. Kilit sırası: ekip (FOR UPDATE) → personel (FOR UPDATE); createShift ve createLeave de
   * personel satırını FOR UPDATE ile kilitlediği için bu işlemlerle sırayla çalışır. Kontroller kilit
   * alındıktan sonra yapılır; öncelik: vardiya → izin → son aktif üye. Vardiya ve izin kayıtları (tüm
   * durumlarıyla) geçmiş veri olarak korunur: silinmez, FK NULL yapılmaz.
   */
  async remove(workforceUser: WorkforceUser): Promise<void> {
    try {
      await this.workforceUserRepository.manager.transaction(async (manager) => {
        const locked = await lockMemberWithTeam(manager, workforceUser.id);
        if (!locked) throw workforceUserNotFound();

        const where = { workforceUserId: locked.member.id };
        if (await manager.getRepository(Shift).exists({ where })) {
          throw deleteConflict(WORKFORCE_USER_DELETE_MESSAGES.hasShifts);
        }
        if (await manager.getRepository(LeaveRequest).exists({ where })) {
          throw deleteConflict(WORKFORCE_USER_DELETE_MESSAGES.hasLeaves);
        }
        await assertNotLastActiveMember(manager, locked.member, 'silinemez');
        await manager.getRepository(WorkforceUser).remove(locked.member);
      });
    } catch (error) {
      // Transaction burada zaten rollback edilmiş ve bağlantı havuza dönmüştür (EntityManager.transaction).
      // Son savunma hattı: bilinen kurallarda olmayan bir FK referansı 500 yerine 409 döner ve loglanır.
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === FOREIGN_KEY_VIOLATION) {
        const { constraint, table } = error.driverError as { constraint?: string; table?: string };
        this.logger.warn(
          `Personel silme beklenmeyen FK ihlaliyle reddedildi workforceUserId=${workforceUser.id} ` +
          `table=${table ?? '-'} constraint=${constraint ?? '-'}`,
        );
        throw deleteConflict(WORKFORCE_USER_DELETE_MESSAGES.hasReferences);
      }
      throw error;
    }
  }
}
