import { HttpStatus, Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOptionsWhere, ILike, IsNull, QueryFailedError, Repository } from 'typeorm';
import { CreateTeamDto } from './dto/create-team.dto';
import { UpdateTeamDto } from './dto/update-team.dto';
import { Team } from './entities/team.entity';
import { FindAllTeamsDto } from './dto/find-all-teams.dto';
import { WorkforceUser } from '../workforce-users/entities/workforce-user.entity';
import {
  TEAM_INTEGRITY_MESSAGES,
  assertNotLastActiveMember,
  assertTeamCanBeDeactivated,
  assertTeamHasNoWorkOrders,
  lockTeam,
} from './team-integrity';

const FOREIGN_KEY_VIOLATION = '23503';

const teamNotFound = () => new RpcException({ statusCode: HttpStatus.NOT_FOUND, message: 'Ekip bulunamadı' });

@Injectable()
export class TeamsService {
  constructor(
    @InjectRepository(Team)
    private readonly teamRepository: Repository<Team>,
    @InjectRepository(WorkforceUser)
    private readonly workforceUserRepository: Repository<WorkforceUser>,
  ) {}


  async create(createTeamDto: CreateTeamDto): Promise<Team> {
    const team = this.teamRepository.create(createTeamDto);
    return await this.teamRepository.save(team);
  }


  async findOne(id: number): Promise<Team | null> {
    return await this.teamRepository.findOne({
      where: { id },
    });
  }


  async findByName(name: string): Promise<Team | null> {
    return await this.teamRepository.findOne({
      where: { name },
    });
  }


  async findAll(query: FindAllTeamsDto) {
    const { page = 1, limit = 10, search, isActive } = query;

    const where: FindOptionsWhere<Team> = {};

    if (search) {
      where.name = ILike(`%${search}%`);
    }

    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    const [items, total] = await this.teamRepository.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data: items, total, page, limit };
  }


  // Ekip satırı kilitlenir; pasife alma kontrolü ve yazma aynı transaction'da yapılır (bkz. team-integrity.ts)
  async update(team: Team, updateTeamDto: UpdateTeamDto): Promise<Team> {
    return this.transaction(async (manager) => {
      const current = await lockTeam(manager, team.id, 'update');
      if (!current) throw teamNotFound();

      if (updateTeamDto.isActive === false && current.isActive) {
        await assertTeamCanBeDeactivated(manager, current.id);
      }

      return manager.getRepository(Team).save(Object.assign(current, updateTeamDto));
    });
  }

  // Üyesi veya (kapalı dahil) iş emri olan ekip silinmez: geçmiş iş emirlerinin ekip bilgisi korunur
  async remove(team: Team): Promise<void> {
    try {
      await this.transaction(async (manager) => {
        const current = await lockTeam(manager, team.id, 'update');
        if (!current) throw teamNotFound();

        const memberCount = await manager.getRepository(WorkforceUser).count({ where: { teamId: current.id } });
        if (memberCount > 0) {
          throw new RpcException({
            statusCode: HttpStatus.CONFLICT,
            message: `Ekipte ${memberCount} personel var. Silmeden önce personelleri ekipten çıkarın`,
          });
        }
        await assertTeamHasNoWorkOrders(manager, current.id);
        await manager.getRepository(Team).remove(current);
      });
    } catch (error) {
      // Son savunma hattı: work_order FK'sı RESTRICT; araç deposu gibi başka bağlı kayıtlar da silmeyi engeller
      if (error instanceof QueryFailedError && (error.driverError as { code?: string }).code === FOREIGN_KEY_VIOLATION) {
        throw new RpcException({ statusCode: HttpStatus.CONFLICT, message: TEAM_INTEGRITY_MESSAGES.deleteWithReferences });
      }
      throw error;
    }
  }


  async findOneWithMembers(id: number): Promise<Team | null> {
    return await this.teamRepository.findOne({
      where: { id },
      relations: { members: true },
      order: { members: { firstname: 'ASC', lastname: 'ASC', id: 'ASC' } },
    });
  }


  // Personeli ekibiyle birlikte getirir (zaten bir ekipteyse ekip adı mesajda lazım)
  async findWorkforceUserWithTeam(id: number): Promise<WorkforceUser | null> {
    return await this.workforceUserRepository.findOne({
      where: { id },
      relations: { team: true },
    });
  }


  // Sadece ekipsiz personeli atar; aynı anda iki istek gelirse yalnızca biri kazanır.
  // Ekip FOR SHARE ile kilitlenir: eşzamanlı silme veya pasife alma ile sırayla çalışır.
  async addMember(teamId: number, workforceUserId: number): Promise<boolean> {
    return this.transaction(async (manager) => {
      const team = await lockTeam(manager, teamId, 'share');
      if (!team) throw teamNotFound();
      if (!team.isActive) {
        throw new RpcException({ statusCode: HttpStatus.CONFLICT, message: 'Pasif bir ekibe personel eklenemez' });
      }

      const result = await manager.getRepository(WorkforceUser).update(
        { id: workforceUserId, teamId: IsNull() },
        { teamId },
      );
      return (result.affected ?? 0) > 0;
    });
  }

  // Kilit sırası: ekip (FOR UPDATE) → personel. Son aktif üye kuralı kilit altında yeniden değerlendirilir.
  async removeMember(teamId: number, workforceUserId: number): Promise<void> {
    await this.transaction(async (manager) => {
      if (!(await lockTeam(manager, teamId, 'update'))) throw teamNotFound();

      const member = await manager.getRepository(WorkforceUser).findOne({
        where: { id: workforceUserId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!member || member.teamId !== teamId) {
        throw new RpcException({ statusCode: HttpStatus.NOT_FOUND, message: 'Personel bu ekipte değil' });
      }

      await assertNotLastActiveMember(manager, member, 'ekipten çıkarılamaz');
      await manager.getRepository(WorkforceUser).update({ id: workforceUserId, teamId }, { teamId: null });
    });
  }

  private transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.teamRepository.manager.transaction(work);
  }
}