import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Flex, Form, InputNumber, List, Select, Table, Tag, Typography, message } from 'antd';
import { isAxiosError } from 'axios';
import { useState } from 'react';
import { Link } from 'react-router';
import { extractErrorMessage } from '../../api/http';
import {
  consumeWorkOrderMaterial, getMaterialSources, graphKey, listMaterials, listMovements, listWarehouses, listWorkOrderMaterials,
  materialKey, materialUnits, movementsKey, replaceWorkOrderMaterials, stockKey, warehouseKey, type MaterialLine, type Movement,
} from '../../api/inventory.api';
import { useAuth } from '../../auth/AuthContext';
import type { WorkOrderDetail } from '../../types/work-order';
import { formatDateTime } from '../../utils/date';
import { formatInventoryNumber } from './formatInventoryNumber';
import InventoryDialog from './InventoryDialog';

type Option = { value: number; label: string };
const quantityRules = [{ required: true, type: 'number' as const, min: 0.000001, max: 1e9 }];

function PlanDialog({ id, lines, options, close, saved }: {
  id: number; lines: MaterialLine[]; options: Option[]; close: () => void; saved: () => void;
}) {
  const [form] = Form.useForm<{ materials: MaterialLine[] }>();
  return <InventoryDialog title="Malzeme planını düzenle" form={form} initialValues={{ materials: lines }}
    save={({ materials }) => replaceWorkOrderMaterials(id, (materials ?? []).map(({ materialId, quantity }) => ({ materialId, quantity })))}
    onClose={close} onSaved={saved}>
    <Form.List name="materials">
      {(fields, { add, remove }) => <Flex vertical gap={12}>
        {fields.map(({ key, name }) => <Flex key={key} gap={8} wrap align="baseline">
          <Form.Item name={[name, 'materialId']} label="Malzeme" rules={[{ required: true }]} style={{ flex: '1 1 165px' }}>
            <Select options={options} showSearch optionFilterProp="label" />
          </Form.Item>
          <Form.Item name={[name, 'quantity']} label="Miktar" rules={quantityRules} style={{ flex: '0 1 110px' }}>
            <InputNumber style={{ width: '100%' }} />
          </Form.Item>
          <Button danger onClick={() => remove(name)}>Kaldır</Button>
        </Flex>)}
        <Button type="dashed" onClick={() => add()} block>Malzeme ekle</Button>
      </Flex>}
    </Form.List>
  </InventoryDialog>;
}

function ConsumeDialog({ id, options, close, saved }: {
  id: number; options: Option[]; close: () => void; saved: () => void;
}) {
  const [form] = Form.useForm<MaterialLine>();
  return <InventoryDialog title="Malzeme kullan" form={form}
    save={(input) => consumeWorkOrderMaterial(id, input)} onClose={close} onSaved={saved}>
    <Form.Item name="materialId" label="Malzeme veya kit" rules={[{ required: true }]}>
      <Select options={options} showSearch optionFilterProp="label" />
    </Form.Item>
    <Form.Item name="quantity" label="Miktar" rules={quantityRules}>
      <InputNumber style={{ width: '100%' }} />
    </Form.Item>
  </InventoryDialog>;
}

export default function WorkOrderMaterials({ order }: { order: Pick<WorkOrderDetail, 'id' | 'status' | 'teamId'> }) {
  const { canPlan } = useAuth();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<'plan' | 'consume'>();
  const [showSources, setShowSources] = useState(false);
  const [usagePage, setUsagePage] = useState(1);
  const { id, status, teamId } = order;
  const planKey = ['inventory', 'work-order-materials', id];
  const canUse = status === 'ASSIGNED' || status === 'IN_PROGRESS';
  const plan = useQuery({ queryKey: planKey, queryFn: () => listWorkOrderMaterials(id) });
  const catalog = useQuery({ queryKey: materialKey, queryFn: listMaterials });
  const usageFilters = { workOrderId: id, type: 'CONSUME' as const, page: usagePage };
  const usage = useQuery({ queryKey: [...movementsKey, usageFilters], queryFn: () => listMovements(usageFilters) });
  const warehouses = useQuery({ queryKey: warehouseKey, queryFn: listWarehouses, enabled: !!usage.data?.items.length });
  const warehouseCodes = new Map(warehouses.data?.map(({ id, code }) => [id, code]));
  const sources = useQuery({
    queryKey: [...graphKey, 'material-sources', id, status, teamId],
    queryFn: () => getMaterialSources(id),
    enabled: canUse && teamId != null && !!plan.data?.length,
    // Graf, atamayı ve araç deposu ilişkisindeki değişiklikleri RabbitMQ üzerinden alır.
    retry: (failureCount, error) => {
      const statusCode = isAxiosError(error) ? error.response?.status : undefined;
      return failureCount < 4 && (statusCode === 404 || statusCode === 409);
    },
    retryDelay: 1_000,
  });
  const lookup = new Map(catalog.data?.map((item) => [item.id, item]));
  const options = catalog.data?.map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` })) ?? [];
  const error = plan.error ?? catalog.error;
  const close = () => setDialog(undefined);

  function saved() {
    message.success(dialog === 'plan' ? 'Malzeme planı kaydedildi' : 'Malzeme kullanımı kaydedildi');
    if (dialog === 'consume') setUsagePage(1);
    close();
    void client.invalidateQueries({ queryKey: planKey });
    void client.invalidateQueries({ queryKey: stockKey });
    void client.invalidateQueries({ queryKey: movementsKey });
    void client.invalidateQueries({ queryKey: graphKey });
  }

  const shortages = sources.data?.shortages ?? [];
  function renderMaterial(materialId: number) {
    const item = lookup.get(materialId);
    return <Link to={`/inventory/materials/${materialId}`}>{item ? `${item.code} · ${item.name}` : `#${materialId}`}</Link>;
  }

  function renderQuantity(quantity: number, row: { materialId: number }) {
    const unit = lookup.get(row.materialId)?.unit;
    return `${formatInventoryNumber(quantity)}${unit ? ' ' + materialUnits[unit] : ''}`;
  }

  return <Flex vertical gap={12}>
    <Flex gap={8} wrap>
      {canPlan && status === 'OPEN' && <Button disabled={!plan.isSuccess || !catalog.isSuccess} onClick={() => setDialog('plan')}>Planı düzenle</Button>}
      {canPlan && canUse && <Button type="primary" disabled={!catalog.isSuccess} onClick={() => setDialog('consume')}>Kullan</Button>}
      {canUse && shortages.length > 0 && <Button aria-expanded={showSources} onClick={() => {
        if (!showSources) void sources.refetch();
        setShowSources(!showSources);
      }}>Nereden?</Button>}
    </Flex>
    {error && <Alert showIcon type="error" message={extractErrorMessage(error)} />}
    {canUse && sources.isError && !sources.isFetching && <Alert showIcon type="warning" message={extractErrorMessage(sources.error)}
      action={<Button size="small" onClick={() => void sources.refetch()}>Tekrar dene</Button>} />}
    {canUse && sources.isSuccess && !sources.isFetching && shortages.length === 0 &&
      <Typography.Text type="secondary">Kaynak önerisine göre araç stoğu planlanan ihtiyacı karşılıyor.</Typography.Text>}
    <Typography.Title level={5}>Malzeme planı</Typography.Title>
    <Table<MaterialLine> rowKey="materialId" dataSource={plan.data} loading={plan.isFetching} pagination={false}
      locale={{ emptyText: 'Malzeme planı boş' }} columns={[
        { title: 'Malzeme', dataIndex: 'materialId', render: renderMaterial },
        { title: 'Planlanan miktar', dataIndex: 'quantity', render: renderQuantity },
      ]} />
    {canUse && showSources && shortages.map(({ material, missing, sources: candidates }) => (
      <Card size="small" key={material.id} title={`${material.code} · Eksik ${formatInventoryNumber(missing)} ${materialUnits[material.unit]}`}>
        <List dataSource={candidates} loading={sources.isFetching} locale={{ emptyText: 'Eksiği karşılayan rota bulunamadı' }}
          renderItem={(candidate) => <List.Item><List.Item.Meta
            title={<Flex gap={8} wrap><Link to={`/inventory/warehouses/${candidate.warehouse.id}`}>{candidate.warehouse.code}</Link>
              {candidate.material.code} {candidate.substitute && <Tag color="blue">Muadil</Tag>}
              <span>{formatInventoryNumber(candidate.hours)} sa</span></Flex>}
            description={`${candidate.route.join(' → ')} · Stok ${formatInventoryNumber(candidate.available)} ${materialUnits[candidate.material.unit]}`}
          /></List.Item>} />
      </Card>
    ))}
    <Typography.Title level={5}>Kullanılan malzemeler</Typography.Title>
    {usage.isError && <Alert showIcon type="error" message={extractErrorMessage(usage.error)}
      action={<Button size="small" onClick={() => void usage.refetch()}>Tekrar dene</Button>} />}
    <Table<Movement> rowKey="id" dataSource={usage.data?.items} loading={usage.isFetching} scroll={{ x: 520 }}
      locale={{ emptyText: usage.isError ? 'Kullanım kayıtları alınamadı' : 'Henüz malzeme kullanılmadı' }}
      pagination={{ current: usagePage, pageSize: usage.data?.limit ?? 20, total: usage.data?.total, showSizeChanger: false,
        hideOnSinglePage: true, onChange: setUsagePage }}
      columns={[
        { title: 'Malzeme', dataIndex: 'materialId', render: renderMaterial },
        { title: 'Kullanılan miktar', dataIndex: 'quantity', render: renderQuantity },
        { title: 'Kaynak depo', dataIndex: 'fromWarehouseId', render: (warehouseId: number | null) =>
          warehouseId == null ? '—' : <Link to={`/inventory/warehouses/${warehouseId}`}>{warehouseCodes.get(warehouseId) ?? `#${warehouseId}`}</Link> },
        { title: 'Tarih', dataIndex: 'createdAt', render: formatDateTime },
      ]} />
    {canPlan && status === 'OPEN' && dialog === 'plan' && plan.data &&
      <PlanDialog id={id} lines={plan.data} options={options} close={close} saved={saved} />}
    {canPlan && canUse && dialog === 'consume' &&
      <ConsumeDialog id={id} options={options} close={close} saved={saved} />}
  </Flex>;
}
