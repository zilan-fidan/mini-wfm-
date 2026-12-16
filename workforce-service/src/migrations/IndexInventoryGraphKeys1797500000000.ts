import type { MigrationInterface, QueryRunner } from 'typeorm';

// Graf tetikleyicileri her satır değişiminde inventory_graph_snapshot görünümünde
// "entity_key = 'stock:3:7'" gibi tek bir kayıt arar. Anahtar sütun değil, her dalda hesaplanan
// bir metin olduğu için PostgreSQL her tabloyu baştan sona tarıyordu: güncelleme başına maliyet
// envanter ve iş emri sayısıyla birlikte büyüyordu.
//
// Bu indeksler görünümdeki anahtar ifadelerinin birebir aynısıdır; planlayıcı koşulu her dala
// itip indeksi kullanır. Görünümler ve tetikleyiciler değişmez, ürettikleri olaylar aynı kalır.
//
// DİKKAT: Görünümdeki bir anahtar ifadesi değişirse karşılığındaki indeks de değişmelidir;
// aksi hâlde indeks sessizce kullanılmaz olur. graph-service/test/inventory-graph.test.cjs
// içindeki plan kontrolü bunu yakalar.
const INDEXES = [
  ['graph_key_warehouse', 'warehouse', `('warehouse:' || id)`],
  ['graph_key_warehouse_links', 'warehouse', `('links:' || id)`],
  ['graph_key_team', 'team', `('team:' || id)`],
  ['graph_key_material', 'material', `('material:' || id)`],
  ['graph_key_material_components', 'material', `('components:' || id)`],
  ['graph_key_material_substitutes', 'material', `('substitutes:' || id)`],
  ['graph_key_stock', 'stock', `('stock:' || warehouse_id || ':' || material_id)`],
  ['graph_key_work_order', 'work_order', `('workOrder:' || id)`],
] as const;

export class IndexInventoryGraphKeys1797500000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // Migration'lar transaction içinde çalışır; CONCURRENTLY kullanılamaz. Tablolar bu projede
    // küçük olduğundan kısa süreli yazma kilidi kabul edilebilir. Büyük bir üretim veritabanında
    // bu indeksler migration dışında CREATE INDEX CONCURRENTLY ile önceden oluşturulmalıdır.
    for (const [name, table, expression] of INDEXES) {
      await queryRunner.query(`CREATE INDEX IF NOT EXISTS ${name} ON workforce.${table} (${expression})`);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const [name] of INDEXES) {
      await queryRunner.query(`DROP INDEX IF EXISTS workforce.${name}`);
    }
  }
}
