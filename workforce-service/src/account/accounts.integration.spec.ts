import { HttpStatus } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { DataSource, getMetadataArgsStorage } from 'typeorm';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.services';
import { AccountRole } from './entities/account-role.enum';
import { Account } from './entities/account.entity';

describe('Hesap yönetimi (PostgreSQL entegrasyon)', () => {
  const schema = `account_management_test_${process.pid}_${Date.now()}`;
  const password = 'eski-parola';
  let db: DataSource;
  let service: AccountsService;
  let controller: AccountsController;
  let passwordHash: string;

  beforeAll(async () => {
    const metadata = getMetadataArgsStorage().tables.find((table) => table.target === Account)!;
    const originalSchema = metadata.schema;
    metadata.schema = schema;
    try {
      db = await new DataSource({
        type: 'postgres',
        url: process.env.ACCOUNTS_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5433/mini_wfm',
        entities: [Account],
      }).initialize();
    } finally {
      metadata.schema = originalSchema;
    }
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.synchronize();
    service = new AccountsService(db.getRepository(Account));
    controller = new AccountsController(service);
    passwordHash = await bcrypt.hash(password, 4);
  });

  beforeEach(() => db.getRepository(Account).clear());

  afterAll(async () => {
    if (!db?.isInitialized) return;
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.destroy();
  });

  it('rol, aktiflik ve parola değişikliklerinde açık oturumları geçersiz kılar', async () => {
    const { id, username } = await service.createAccount({ username: 'planlama', passwordHash, role: AccountRole.PLANNER });

    await expect(controller.validateCredentials({ username, password })).resolves.toMatchObject({ sessionVersion: 0 });
    const updated = await controller.updateAccount({ id, role: AccountRole.VIEWER, isActive: false });
    expect(updated).toMatchObject({ role: AccountRole.VIEWER, isActive: false });
    expect(updated).not.toHaveProperty('passwordHash');
    expect(updated).not.toHaveProperty('sessionVersion');
    await expect(controller.validateCredentials({ username, password })).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: HttpStatus.UNAUTHORIZED }),
    });
    await expect(service.findSessionAccount(id)).resolves.toMatchObject({ isActive: false, sessionVersion: 1 });

    const newPassword = 'yeni-parola';
    await controller.updateAccount({ id, isActive: true, password: newPassword });
    await expect(controller.validateCredentials({ username, password })).rejects.toMatchObject({
      error: expect.objectContaining({ statusCode: HttpStatus.UNAUTHORIZED }),
    });
    await expect(controller.validateCredentials({ username, password: newPassword })).resolves.toMatchObject({
      role: AccountRole.VIEWER,
      sessionVersion: 2,
    });
    await controller.updateAccount({ id, revokeSessions: true });
    await expect(service.findSessionAccount(id)).resolves.toMatchObject({ isActive: true, sessionVersion: 3 });
  });

  it('son aktif yöneticiyi eşzamanlı değişikliklerden korur', async () => {
    const [first, second] = await Promise.all(
      ['admin-1', 'admin-2'].map((username) => service.createAccount({ username, passwordHash, role: AccountRole.ADMIN })),
    );

    const outcomes = await Promise.allSettled([
      controller.updateAccount({ id: first.id, isActive: false }),
      controller.updateAccount({ id: second.id, role: AccountRole.PLANNER }),
    ]);

    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes).toContainEqual({
      status: 'rejected',
      reason: expect.objectContaining({ error: expect.objectContaining({ statusCode: HttpStatus.CONFLICT }) }),
    });
    const activeAdmins = await db.getRepository(Account).countBy({ role: AccountRole.ADMIN, isActive: true });
    expect(activeAdmins).toBe(1);
  });
});
