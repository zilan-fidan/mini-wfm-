import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Flex, Input, Popconfirm, Space, Table, Tabs, Tag, message } from 'antd';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { extractErrorMessage } from '../api/http';
import {
  deleteMaterial, deleteWarehouse, listMaterials, listWarehouses, materialUnits, warehouseTypes, type Material, type Warehouse,
} from '../api/inventory.api';
import { listTeams } from '../api/teams.api';
import { useAuth } from '../auth/AuthContext';
import MaterialDialog from '../components/inventory/MaterialDialog';
import MaterialRelationsDrawer from '../components/inventory/MaterialRelationsDrawer';
import WarehouseDialog from '../components/inventory/WarehouseDialog';
import WarehouseLinksDrawer from '../components/inventory/WarehouseLinksDrawer';
import PageHeader from '../components/PageHeader';

type CatalogEdit = { kind: 'warehouse'; row: Warehouse | null } | { kind: 'material'; row: Material | null };
type CatalogDetail = { kind: 'warehouse' | 'material'; id: number };

const warehouseKey = ['inventory', 'warehouses'];
const materialKey = ['inventory', 'materials'];

function statusTag(active: boolean) {
  return <Tag color={active ? 'green' : undefined}>{active ? 'Aktif' : 'Pasif'}</Tag>;
}

export default function InventoryPage() {
  const { canManage } = useAuth();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<CatalogEdit>();
  const [detail, setDetail] = useState<CatalogDetail>();
  const activeTab = params.get('tab') === 'materials' ? 'materials' : 'warehouses';
  const warehouses = useQuery({
    queryKey: warehouseKey, queryFn: listWarehouses,
    enabled: activeTab === 'warehouses' || detail?.kind === 'warehouse',
  });
  const materials = useQuery({
    queryKey: materialKey, queryFn: listMaterials,
    enabled: activeTab === 'materials' || detail?.kind === 'material',
  });
  const teams = useQuery({
    queryKey: ['teams', 'options', { onlyActive: undefined }],
    queryFn: () => listTeams({ limit: 100 }),
    enabled: activeTab === 'warehouses' && !!warehouses.data?.some(({ teamId }) => teamId !== null),
    staleTime: 60_000,
  });
  const remove = useMutation({
    mutationFn: ({ kind, id }: CatalogDetail) => kind === 'warehouse' ? deleteWarehouse(id) : deleteMaterial(id),
    onSuccess: (_, { kind }) => {
      message.success(kind === 'warehouse' ? 'Depo silindi' : 'Malzeme silindi');
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
  });

  const teamNames = new Map(teams.data?.data.map(({ id, name }) => [id, name]));
  const selectedWarehouse = detail?.kind === 'warehouse' ? warehouses.data?.find(({ id }) => id === detail.id) : undefined;
  const selectedMaterial = detail?.kind === 'material' ? materials.data?.find(({ id }) => id === detail.id) : undefined;
  const list = activeTab === 'warehouses' ? warehouses : materials;
  const term = search.trim();
  const matches = ({ code, name }: Warehouse | Material) =>
    code.toLowerCase().includes(term.toLowerCase()) || name.toLocaleLowerCase('tr-TR').includes(term.toLocaleLowerCase('tr-TR'));

  const saved = () => {
    message.success(edit?.kind === 'warehouse' ? 'Depo kaydedildi' : 'Malzeme kaydedildi');
    void queryClient.invalidateQueries({ queryKey: edit?.kind === 'warehouse' ? warehouseKey : materialKey });
    setEdit(undefined);
  };

  function changeTab(tab: string) {
    remove.reset();
    setSearch('');
    setParams(tab === 'materials' ? { tab } : {});
  }

  return (
    <>
      <PageHeader title="Envanter" />
      <Card className="page-card">
        <Flex vertical gap={16}>
          <Tabs activeKey={activeTab} onChange={changeTab} items={[
            { key: 'warehouses', label: 'Depolar' },
            { key: 'materials', label: 'Malzemeler ve kitler' },
          ]} />
          <Flex justify="space-between" align="center" wrap gap={12}>
            <Input allowClear aria-label="Kod veya ada göre ara" placeholder="Kod veya ada göre ara"
              value={search} onChange={(event) => setSearch(event.target.value)} style={{ maxWidth: 320 }} />
            {canManage && <Button type="primary" icon={<PlusOutlined />} onClick={() => {
              setEdit({ kind: activeTab === 'warehouses' ? 'warehouse' : 'material', row: null });
            }}>{activeTab === 'warehouses' ? 'Yeni depo' : 'Yeni malzeme'}</Button>}
          </Flex>
          {list.isError && <Alert type="error" showIcon message={extractErrorMessage(list.error)}
            action={<Button size="small" onClick={() => void list.refetch()}>Tekrar dene</Button>} />}
          {remove.isError && <Alert type="error" showIcon message={extractErrorMessage(remove.error)} />}
          {activeTab === 'warehouses' ? (
            <Table<Warehouse> rowKey="id" loading={warehouses.isFetching} dataSource={warehouses.data?.filter(matches)}
              scroll={{ x: 840 }} pagination={{ pageSize: 10, showSizeChanger: false }}
              locale={{ emptyText: 'Depo bulunamadı' }}
              columns={[
                { title: 'Kod', dataIndex: 'code' },
                { title: 'Depo', dataIndex: 'name' },
                { title: 'Tür', dataIndex: 'type', render: (type: Warehouse['type']) => warehouseTypes[type] },
                { title: 'Ekip', dataIndex: 'teamId', render: (id: number | null) => id === null ? '—' : teamNames.get(id) ?? `Ekip #${id}` },
                { title: 'Konum', dataIndex: 'location', render: (location: Warehouse['location']) =>
                  location ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}` : '—' },
                { title: 'Durum', dataIndex: 'active', render: statusTag },
                { title: 'İşlemler', key: 'actions', render: (_, row) => (
                  <Space wrap>
                    <Button type="link" onClick={() => setDetail({ kind: 'warehouse', id: row.id })}>Bağlantılar</Button>
                    {canManage && <>
                      <Button size="small" onClick={() => setEdit({ kind: 'warehouse', row })}>Düzenle</Button>
                      <Popconfirm title="Depo ve transfer bağlantıları silinsin mi?" okText="Sil" cancelText="Vazgeç"
                        onConfirm={() => remove.mutateAsync({ kind: 'warehouse', id: row.id }).catch(() => undefined)}>
                        <Button size="small" danger disabled={remove.isPending}>Sil</Button>
                      </Popconfirm>
                    </>}
                  </Space>
                ) },
              ]}
            />
          ) : (
            <Table<Material> rowKey="id" loading={materials.isFetching} dataSource={materials.data?.filter(matches)}
              scroll={{ x: 740 }} pagination={{ pageSize: 10, showSizeChanger: false }}
              locale={{ emptyText: 'Malzeme bulunamadı' }}
              columns={[
                { title: 'Kod', dataIndex: 'code' },
                { title: 'Malzeme', dataIndex: 'name' },
                { title: 'Birim', dataIndex: 'unit', render: (unit: Material['unit']) => materialUnits[unit] },
                { title: 'Tür', dataIndex: 'isKit', render: (isKit: boolean) => isKit ? <Tag color="blue">Kit</Tag> : 'Malzeme' },
                { title: 'Durum', dataIndex: 'active', render: statusTag },
                { title: 'İşlemler', key: 'actions', render: (_, row) => (
                  <Space wrap>
                    <Button type="link" onClick={() => setDetail({ kind: 'material', id: row.id })}>
                      {row.isKit ? 'Bileşenler ve muadiller' : 'Muadiller'}
                    </Button>
                    {canManage && <>
                      <Button size="small" onClick={() => setEdit({ kind: 'material', row })}>Düzenle</Button>
                      <Popconfirm title="Malzeme silinsin mi?" okText="Sil" cancelText="Vazgeç"
                        onConfirm={() => remove.mutateAsync({ kind: 'material', id: row.id }).catch(() => undefined)}>
                        <Button size="small" danger disabled={remove.isPending}>Sil</Button>
                      </Popconfirm>
                    </>}
                  </Space>
                ) },
              ]}
            />
          )}
        </Flex>
      </Card>
      {canManage && edit?.kind === 'warehouse' && <WarehouseDialog warehouse={edit.row} onClose={() => setEdit(undefined)} onSaved={saved} />}
      {canManage && edit?.kind === 'material' && <MaterialDialog material={edit.row} onClose={() => setEdit(undefined)} onSaved={saved} />}
      {selectedWarehouse && <WarehouseLinksDrawer key={selectedWarehouse.id} warehouse={selectedWarehouse}
        warehouses={warehouses.data ?? []} canManage={canManage} onClose={() => setDetail(undefined)} />}
      {selectedMaterial && <MaterialRelationsDrawer key={selectedMaterial.id} material={selectedMaterial}
        materials={materials.data ?? []} canManage={canManage} onClose={() => setDetail(undefined)} />}
    </>
  );
}
