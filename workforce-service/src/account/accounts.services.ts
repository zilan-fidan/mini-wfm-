import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { Account } from './entities/account.entity';

// Hesap güncelleme transaction’larının eşzamanlı çalışmasını engeller.
const ACCOUNT_MANAGEMENT_LOCK = 1795800000;

@Injectable()
export class AccountsService {
  constructor(
    @InjectRepository(Account)
    private readonly accountRepository: Repository<Account>,
  ) {}

  // Kullanıcı adına göre hesap bul
  async findByUsername(username: string) {
    return this.accountRepository.findOne({
      where: { username },
    });
  }

  // Yeni hesap kaydet
  async createAccount(data: Partial<Account>) {
    const account = this.accountRepository.create(data);
    return this.accountRepository.save(account);
  }

  // Bütün hesapları getir
  async findAllAccounts() {
    return this.accountRepository.find({
      order: { id: 'ASC' },
    });
  }

  findSessionAccount(id: number) {
    return this.accountRepository.findOne({
      where: { id },
      select: { id: true, username: true, role: true, isActive: true, sessionVersion: true },
    });
  }

  withAccountUpdate<T>(
    action: (accounts: Pick<AccountsService, 'findAccount' | 'countAccounts' | 'updateAccountAndIncrementSessionVersion'>) => Promise<T>,
  ): Promise<T> {
    return this.accountRepository.manager.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock($1)', [ACCOUNT_MANAGEMENT_LOCK]);
      return action(new AccountsService(manager.getRepository(Account)));
    });
  }

  findAccount(id: number) {
    return this.accountRepository.findOneBy({ id });
  }

  countAccounts(where: FindOptionsWhere<Account>) {
    return this.accountRepository.countBy(where);
  }

  async updateAccountAndIncrementSessionVersion(
    id: number,
    changes: Partial<Pick<Account, 'role' | 'isActive' | 'passwordHash'>>,
  ) {
    await this.accountRepository.update(id, {
      ...changes,
      sessionVersion: () => '"session_version" + 1',
    });
    return this.accountRepository.findOneByOrFail({ id });
  }

  // Şifre hash'i ile birlikte hesap bul
  async findByUsernameWithPassword(username: string) {
    return this.accountRepository
      .createQueryBuilder('account')
      .addSelect(['account.passwordHash', 'account.sessionVersion'])
      .where('account.username = :username', { username })
      .getOne();
  }
}
