import { EntityManager, In } from 'typeorm';
import { Material, MaterialComponent, MaterialSubstitute, Warehouse, WarehouseLink } from '../inventory/inventory.entity';
import { lockMaterialCatalog } from '../inventory/inventory.service';
import { Team } from '../teams/entities/team.entity';

export async function seedInventoryDemo(manager: EntityManager): Promise<void> {
  const teamName = 'Saha Ekibi 1';
  await manager.createQueryBuilder().insert().into(Team).values({ name: teamName }).orIgnore().execute();
  const team = await manager.findOneByOrFail(Team, { name: teamName });

  const warehouses = [
    { code: 'MERKEZ', name: 'Merkez', type: 'CENTRAL', location: { lat: 41.020, lng: 28.950 } },
    { code: 'BOLGE-K', name: 'Kadıköy bölge deposu', type: 'REGIONAL', location: { lat: 40.991, lng: 29.024 } },
    { code: 'BOLGE-B', name: 'Beşiktaş bölge deposu', type: 'REGIONAL', location: { lat: 41.043, lng: 29.009 } },
    { code: 'ARAC-1', name: 'Saha Ekibi 1 aracı', type: 'VEHICLE', teamId: team.id },
  ] as const;
  await manager.createQueryBuilder().insert().into(Warehouse).values([...warehouses])
    .onConflict('("code") DO NOTHING').execute();
  const depots = await manager.findBy(Warehouse, { code: In(warehouses.map(({ code }) => code)) });
  const warehouseIds = new Map(depots.map(({ id, code }) => [code, id]));
  const links = [
    ['MERKEZ', 'BOLGE-K', 4], ['MERKEZ', 'BOLGE-B', 4], ['BOLGE-B', 'BOLGE-K', 2],
    ['BOLGE-K', 'ARAC-1', 1], ['MERKEZ', 'ARAC-1', 6],
  ] as const;
  await manager.createQueryBuilder().insert().into(WarehouseLink).values(
    links.map(([from, to, transferHours]) => ({
      fromWarehouseId: warehouseIds.get(from)!, toWarehouseId: warehouseIds.get(to)!, transferHours,
    })),
  ).orIgnore().execute();

  await lockMaterialCatalog(manager);
  const materials = [
    { code: 'KNK-01', name: 'Konnektör', unit: 'PIECE' },
    { code: 'EK-01', name: 'Ek kutusu', unit: 'PIECE' },
    { code: 'EK-02', name: 'Ek kutusu, eski model', unit: 'PIECE' },
    { code: 'FBR-01', name: 'Fiber kablo', unit: 'METER' },
    { code: 'KIT-KNK', name: 'Konnektör seti', unit: 'PIECE', isKit: true },
    { code: 'KIT-FBR', name: 'Fiber bağlantı kiti', unit: 'PIECE', isKit: true },
  ] as const;
  const { raw }: { raw: { code: string }[] } = await manager.createQueryBuilder()
    .insert().into(Material).values([...materials]).orIgnore().returning(['code']).updateEntity(false).execute();
  const insertedCodes = new Set(raw.map(({ code }) => code));
  const records = await manager.findBy(Material, { code: In(materials.map(({ code }) => code)) });
  const materialIds = new Map(records.map(({ id, code }) => [code, id]));
  const components = [
    ['KIT-KNK', 'KNK-01', 4], ['KIT-KNK', 'EK-01', 1], ['KIT-FBR', 'KIT-KNK', 2], ['KIT-FBR', 'FBR-01', 50],
  ] as const;
  const newComponents = components.filter(([kit]) => insertedCodes.has(kit)).map(([kit, component, quantity]) => ({
    kitId: materialIds.get(kit)!, componentId: materialIds.get(component)!, quantity,
  }));
  if (newComponents.length) await manager.insert(MaterialComponent, newComponents);
  await manager.createQueryBuilder().insert().into(MaterialSubstitute).values({
    materialId: materialIds.get('EK-01')!, substituteId: materialIds.get('EK-02')!,
  }).orIgnore().execute();
}
