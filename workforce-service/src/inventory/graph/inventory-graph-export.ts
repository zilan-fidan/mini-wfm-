export const inventoryGraphSnapshotSql = 'SELECT pg_current_snapshot()::text AS snapshot';
export const inventoryGraphRecordsSql = `
  SELECT kind, entity_key AS key, payload AS data
  FROM workforce.inventory_graph_snapshot
  ORDER BY CASE
    WHEN kind IN ('warehouseChanged', 'materialChanged') THEN 0
    WHEN kind = 'workOrderMaterialsChanged' THEN 2 ELSE 1 END, entity_key
`;
