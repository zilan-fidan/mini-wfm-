import { useQuery } from '@tanstack/react-query';
import { Alert, Card, DatePicker, Flex, Select, Table } from 'antd';
import dayjs from 'dayjs';
import { Link, useSearchParams } from 'react-router';
import { extractErrorMessage } from '../api/http';
import {
  inventoryId, listMaterials, listMovements, listWarehouses, materialKey, materialUnits, movementLabels,
  movementsKey, warehouseKey, type Movement, type MovementType,
} from '../api/inventory.api';
import { formatInventoryNumber } from '../components/inventory/formatInventoryNumber';
import PageHeader from '../components/PageHeader';

const dateFormat = 'YYYY-MM-DD';
const time = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });

function readDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = dayjs(value);
  return date.isValid() && date.format(dateFormat) === value ? date : null;
}

export default function StockMovementsPage() {
  const [params, setParams] = useSearchParams();
  const page = inventoryId(params.get('page')) ?? 1;
  const warehouseId = inventoryId(params.get('warehouseId'));
  const materialId = inventoryId(params.get('materialId'));
  const rawType = params.get('type');
  const type = rawType && Object.hasOwn(movementLabels, rawType) ? rawType as MovementType : undefined;
  const from = readDate(params.get('from'));
  const to = readDate(params.get('to'));
  const filters = { page, warehouseId, materialId, type, from: from?.format(dateFormat), to: to?.format(dateFormat) };
  const movements = useQuery({ queryKey: [...movementsKey, filters], queryFn: () => listMovements(filters) });
  const warehouses = useQuery({ queryKey: warehouseKey, queryFn: listWarehouses });
  const materials = useQuery({ queryKey: materialKey, queryFn: listMaterials });
  const warehouseCodes = new Map(warehouses.data?.map(({ id, code }) => [id, code]));
  const materialsById = new Map(materials.data?.map((material) => [material.id, material]));
  function update(values: Record<string, string | number | undefined>) {
    const next = new URLSearchParams(params);
    next.delete('page');
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) next.delete(key);
      else next.set(key, String(value));
    }
    setParams(next);
  }
  const warehouse = (id: number | null) => id == null ? '—' : <Link to={`/inventory/warehouses/${id}`}>{warehouseCodes.get(id) ?? `#${id}`}</Link>;
  const error = movements.error ?? warehouses.error ?? materials.error;

  return <>
    <PageHeader title="Stok hareketleri" />
    <Card className="page-card">
      <Flex wrap gap={12} style={{ marginBottom: 16 }}>
        <Select aria-label="Depo" placeholder="Tüm depolar" allowClear showSearch optionFilterProp="label"
          style={{ minWidth: 180 }} value={warehouseId} loading={warehouses.isFetching} onChange={(value) => update({ warehouseId: value })}
          options={warehouses.data?.map(({ id, code }) => ({ value: id, label: code }))} />
        <Select aria-label="Malzeme" placeholder="Tüm malzemeler" allowClear showSearch optionFilterProp="label"
          style={{ minWidth: 180 }} value={materialId} loading={materials.isFetching} onChange={(value) => update({ materialId: value })}
          options={materials.data?.map(({ id, code }) => ({ value: id, label: code }))} />
        <Select aria-label="Hareket türü" placeholder="Tüm türler" allowClear style={{ minWidth: 145 }} value={type}
          onChange={(value) => update({ type: value })} options={Object.entries(movementLabels).map(([value, label]) => ({ value, label }))} />
        <DatePicker.RangePicker aria-label="Hareket tarih aralığı" value={from || to ? [from, to] : null}
          onChange={(dates) => update({ from: dates?.[0]?.format(dateFormat), to: dates?.[1]?.format(dateFormat) })} />
      </Flex>
      {error && <Alert type="error" showIcon message={extractErrorMessage(error)} />}
      <Table<Movement> className="data-grid" size="middle" rowKey="id" dataSource={movements.data?.items} loading={movements.isFetching} scroll={{ x: 800 }}
        pagination={{ current: page, pageSize: 20, total: movements.data?.total, showSizeChanger: false, onChange: (next) => update({ page: next === 1 ? undefined : next }) }}
        columns={[
          { title: 'Tarih', dataIndex: 'createdAt', render: (value: string) => time.format(new Date(value)) },
          { title: 'Tür', dataIndex: 'type', render: (value: MovementType) => movementLabels[value] },
          { title: 'Malzeme', dataIndex: 'materialId', render: (id: number) => <Link to={`/inventory/materials/${id}`}>{materialsById.get(id)?.code ?? `#${id}`}</Link> },
          { title: 'Kaynak', dataIndex: 'fromWarehouseId', render: warehouse },
          { title: 'Hedef', dataIndex: 'toWarehouseId', render: warehouse },
          { title: 'Miktar', dataIndex: 'quantity', render: (quantity: number, row) => {
            const unit = materialsById.get(row.materialId)?.unit;
            return `${formatInventoryNumber(quantity)}${unit ? ' ' + materialUnits[unit] : ''}`;
          } },
          { title: 'İş emri', dataIndex: 'workOrderId', render: (id: number | null) => id && <Link to={`/work-orders/${id}`}>#{id}</Link> },
          { title: 'Not', dataIndex: 'note' },
        ]} />
    </Card>
  </>;
}
