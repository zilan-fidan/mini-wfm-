import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Drawer, Flex, Form, InputNumber, Popconfirm, Select, Space, Table, message } from 'antd';
import { useState } from 'react';
import { extractErrorMessage } from '../../api/http';
import {
  deleteWarehouseLink, listWarehouseLinks, saveWarehouseLink, type Warehouse, type WarehouseLink,
} from '../../api/inventory.api';
import { formatInventoryNumber } from './formatInventoryNumber';
import InventoryDialog from './InventoryDialog';

type LinkInput = Omit<WarehouseLink, 'fromWarehouseId'>;

function LinkDialog({
  warehouseId, link, warehouses, onClose, onSaved,
}: {
  warehouseId: number;
  link: WarehouseLink | null;
  warehouses: Warehouse[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form] = Form.useForm<LinkInput>();
  return (
    <InventoryDialog<LinkInput>
      title={link ? 'Transfer bağlantısını düzenle' : 'Yeni transfer bağlantısı'}
      form={form} initialValues={link ? { toWarehouseId: link.toWarehouseId, transferHours: link.transferHours } : undefined}
      save={(values) => saveWarehouseLink(warehouseId, { ...values, toWarehouseId: link?.toWarehouseId ?? values.toWarehouseId }, !!link)}
      onClose={onClose} onSaved={onSaved}
    >
      <Form.Item name="toWarehouseId" label="Hedef depo" rules={[{ required: true }]}>
        <Select disabled={!!link} showSearch optionFilterProp="label" options={warehouses
          .filter(({ id }) => id !== warehouseId)
          .map(({ id, code, name }) => ({ value: id, label: `${code} · ${name}` }))} />
      </Form.Item>
      <Form.Item name="transferHours" label="Transfer süresi (saat)" rules={[
        { required: true }, { type: 'number', min: 0.5, max: 72, message: 'Süre 0,5–72 saat arasında olmalı' },
      ]}>
        <InputNumber min={0.5} max={72} style={{ width: '100%' }} />
      </Form.Item>
    </InventoryDialog>
  );
}

export default function WarehouseLinksDrawer({
  warehouse, warehouses, canManage, onClose,
}: { warehouse: Warehouse; warehouses: Warehouse[]; canManage: boolean; onClose: () => void }) {
  const [editing, setEditing] = useState<{ link: WarehouseLink | null }>();
  const queryClient = useQueryClient();
  const queryKey = ['inventory', 'links', warehouse.id];
  const links = useQuery({ queryKey, queryFn: () => listWarehouseLinks(warehouse.id) });
  const remove = useMutation({
    mutationFn: (to: number) => deleteWarehouseLink(warehouse.id, to),
    onSuccess: () => { message.success('Bağlantı silindi'); void queryClient.invalidateQueries({ queryKey }); },
  });
  const warehouseLabel = (id: number) => {
    const target = warehouses.find((item) => item.id === id);
    return target ? `${target.code} · ${target.name}` : `Depo #${id}`;
  };

  return (
    <Drawer open title={`${warehouse.code} · Transfer bağlantıları`} onClose={onClose} width="min(680px, 100vw)">
      <Flex vertical gap={16}>
        {canManage && <Button type="primary" onClick={() => setEditing({ link: null })} style={{ alignSelf: 'flex-start' }}>
          Yeni bağlantı
        </Button>}
        {links.isError && <Alert type="error" showIcon message={extractErrorMessage(links.error)}
          action={<Button size="small" onClick={() => void links.refetch()}>Tekrar dene</Button>} />}
        {remove.isError && <Alert type="error" showIcon message={extractErrorMessage(remove.error)} />}
        <Table<WarehouseLink> rowKey="toWarehouseId" size="small" scroll={{ x: 460 }}
          loading={links.isFetching} dataSource={links.data} pagination={false}
          locale={{ emptyText: 'Bu depodan çıkan transfer bağlantısı yok' }}
          columns={[
            { title: 'Hedef depo', dataIndex: 'toWarehouseId', render: warehouseLabel },
            { title: 'Transfer süresi', dataIndex: 'transferHours', render: (hours: number) => `${formatInventoryNumber(hours)} sa` },
            ...(canManage ? [{
              title: 'İşlemler', key: 'actions', render: (_: unknown, link: WarehouseLink) => (
                <Space wrap>
                  <Button size="small" onClick={() => setEditing({ link })}>Düzenle</Button>
                  <Popconfirm title="Transfer bağlantısı silinsin mi?" okText="Sil" cancelText="Vazgeç"
                    onConfirm={() => remove.mutateAsync(link.toWarehouseId).catch(() => undefined)}>
                    <Button size="small" danger disabled={remove.isPending}>Sil</Button>
                  </Popconfirm>
                </Space>
              ),
            }] : []),
          ]}
        />
      </Flex>
      {canManage && editing && <LinkDialog warehouseId={warehouse.id} link={editing.link} warehouses={warehouses}
        onClose={() => setEditing(undefined)} onSaved={() => {
          setEditing(undefined);
          message.success('Bağlantı kaydedildi');
          void queryClient.invalidateQueries({ queryKey });
        }} />}
    </Drawer>
  );
}
