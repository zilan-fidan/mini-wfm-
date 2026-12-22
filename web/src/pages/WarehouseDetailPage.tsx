import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Checkbox, Flex, Form, Input, InputNumber, Select, Table, message } from 'antd';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { extractErrorMessage } from '../api/http';
import {
  changeStock, getWarehouse, graphKey, inventoryId, listMaterials, listStock, listWarehouses,
  materialKey, materialUnits, movementsKey, stockKey, warehouseKey, warehouseTypes, type StockRow,
} from '../api/inventory.api';
import { useAuth } from '../auth/AuthContext';
import InventoryDialog from '../components/inventory/InventoryDialog';
import { formatInventoryNumber } from '../components/inventory/formatInventoryNumber';
import PageHeader from '../components/PageHeader';

const operations = { in: 'Giriş', out: 'Çıkış', transfer: 'Transfer' } as const;
type Operation = keyof typeof operations;
type MovementForm = { materialId: number; quantity: number; note?: string; toWarehouseId?: number };

function StockDialog({ id, operation, close, saved }: {
  id: number; operation: Operation; close: () => void; saved: () => void;
}) {
  const [form] = Form.useForm<MovementForm>();
  const materials = useQuery({ queryKey: materialKey, queryFn: listMaterials });
  const warehouses = useQuery({ queryKey: warehouseKey, queryFn: listWarehouses, enabled: operation === 'transfer' });
  const lookupError = materials.error ?? warehouses.error;

  return (
    <InventoryDialog title={`Stok · ${operations[operation]}`} form={form}
      save={(input) => changeStock(operation, id, input)} onClose={close} onSaved={saved}>
      {lookupError && <Alert type="error" showIcon message={extractErrorMessage(lookupError)} />}
      {operation === 'transfer' && <Form.Item name="toWarehouseId" label="Hedef depo" rules={[{ required: true }]}>
        <Select showSearch optionFilterProp="label" loading={warehouses.isFetching}
          options={warehouses.data?.filter((row) => row.id !== id).map((row) => ({ value: row.id, label: `${row.code} · ${row.name}` }))} />
      </Form.Item>}
      <Form.Item name="materialId" label="Malzeme" rules={[{ required: true }]}>
        <Select showSearch optionFilterProp="label" loading={materials.isFetching}
          options={materials.data?.filter((row) => !row.isKit).map((row) => ({ value: row.id, label: `${row.code} · ${row.name}` }))} />
      </Form.Item>
      <Form.Item name="quantity" label="Miktar" rules={[{ required: true, type: 'number', min: 0.000001, max: 1e9 }]}>
        <InputNumber style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item name="note" label="Not" rules={[{ required: operation === 'out', whitespace: true }]}>
        <Input.TextArea maxLength={500} />
      </Form.Item>
    </InventoryDialog>
  );
}

function WarehouseStock({ id }: { id: number }) {
  const { canPlan } = useAuth();
  const client = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [hideZero, setHideZero] = useState(false);
  const [operation, setOperation] = useState<Operation>();
  const filters = { page, search: search.trim() || undefined, hideZero };
  const warehouse = useQuery({ queryKey: [...warehouseKey, id], queryFn: () => getWarehouse(id) });
  const stock = useQuery({ queryKey: [...stockKey, id, filters], queryFn: () => listStock(id, filters), enabled: warehouse.isSuccess });

  function saved() {
    message.success('Stok hareketi kaydedildi');
    setOperation(undefined);
    void client.invalidateQueries({ queryKey: stockKey });
    void client.invalidateQueries({ queryKey: movementsKey });
    void client.invalidateQueries({ queryKey: graphKey });
  }

  return <>
    <PageHeader title={warehouse.data ? `${warehouse.data.code} · ${warehouse.data.name}` : 'Depo'}
      subtitle={warehouse.data && warehouseTypes[warehouse.data.type]} extra={<Link to="/inventory/warehouses">Depolar</Link>} />
    {warehouse.isError && <Alert type="error" showIcon message={extractErrorMessage(warehouse.error)} />}
    {warehouse.isSuccess && <Card className="page-card" title="Depo stoku">
      <Flex gap={12} wrap align="center" style={{ marginBottom: 16 }}>
        <Input.Search allowClear aria-label="Stok ara" placeholder="Malzeme kodu veya adı" maxLength={200}
          onSearch={(value) => { setSearch(value); setPage(1); }} style={{ maxWidth: 300 }} />
        <Checkbox checked={hideZero} onChange={(event) => { setHideZero(event.target.checked); setPage(1); }}>
          Sıfır stokları gizle
        </Checkbox>
        {canPlan && (Object.keys(operations) as Operation[]).map((key) => (
          <Button key={key} onClick={() => setOperation(key)}>{operations[key]}</Button>
        ))}
      </Flex>
      {stock.isError && <Alert type="error" showIcon message={extractErrorMessage(stock.error)} />}
      <Table<StockRow> className="data-grid" size="middle" rowKey="materialId" dataSource={stock.data?.items} loading={stock.isFetching}
        pagination={{ current: page, pageSize: 20, total: stock.data?.total, showSizeChanger: false, onChange: setPage }}
        columns={[
          { title: 'Kod', dataIndex: 'code', render: (code: string, row) => <Link to={`/inventory/materials/${row.materialId}`}>{code}</Link> },
          { title: 'Malzeme', dataIndex: 'name' },
          { title: 'Miktar', dataIndex: 'quantity', align: 'right', render: (quantity: number, row) => `${formatInventoryNumber(quantity)} ${materialUnits[row.unit]}` },
        ]} />
    </Card>}
    {canPlan && operation && <StockDialog id={id} operation={operation} close={() => setOperation(undefined)} saved={saved} />}
  </>;
}

export default function WarehouseDetailPage() {
  const id = inventoryId(useParams().id);
  return id ? <WarehouseStock key={id} id={id} /> : <Alert type="error" message="Geçersiz depo kimliği" />;
}
