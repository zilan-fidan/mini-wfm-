import { HttpStatus, Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, ILike, Repository } from 'typeorm';
import { CreateWorkforceUserDto } from './dto/create-workforce-user.dto';
import { UpdateWorkforceUserDto } from './dto/update-workforce-user.dto';
import { WorkforceUser } from './entities/workforce-user.entity';
import { FindAllWorkforceUsersDto } from './dto/find-all-workforce-users.dto';
import { assertNotLastActiveMember, lockMemberWithTeam } from '../teams/team-integrity';

const workforceUserNotFound = () =>
  new RpcException({ statusCode: HttpStatus.NOT_FOUND, message: 'Personel bulunamadı' });

@Injectable()
export class WorkforceUsersService {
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


  async remove(workforceUser: WorkforceUser): Promise<void> {
    await this.workforceUserRepository.manager.transaction(async (manager) => {
      const locked = await lockMemberWithTeam(manager, workforceUser.id);
      if (!locked) throw workforceUserNotFound();

      await assertNotLastActiveMember(manager, locked.member, 'silinemez');
      await manager.getRepository(WorkforceUser).remove(locked.member);
    });
  }
}
