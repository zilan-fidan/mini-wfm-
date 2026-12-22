import { CarOutlined, EditOutlined, PlusOutlined, ReloadOutlined, TruckOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Input, Select, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  formatPlate, listVehicles, vehicleStatuses, vehiclesKey, vehicleTypes, vehicleWorkStatuses, type Vehicle,
} from '../api/vehicles.api';
import { useAuth } from '../auth/AuthContext';
import PageHeader from '../components/PageHeader';
import VehicleDialog from '../components/VehicleDialog';

const TYPE_ICONS: Record<Vehicle['type'], ReactNode> = {
  PICKUP_4X4: <CarOutlined />,
  BUCKET_TRUCK: <TruckOutlined />,
  VAN: <TruckOutlined />,
  CAR: <CarOutlined />,
  TRUCK: <TruckOutlined />,
};

const EMPTY = <Typography.Text type="secondary">—</Typography.Text>;
const km = new Intl.NumberFormat('tr-TR');

export default function VehiclesPage() {
  const { canManage } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Vehicle['status']>();
  const [editing, setEditing] = useState<Vehicle | 'new' | null>(null);
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: vehiclesKey,
    queryFn: ({ signal }) => listVehicles(signal),
  });

  // Plaka Latin harfle saklanır ("i" → "I"); isim Türkçe kurallarla karşılaştırılır
  const plateTerm = search.replace(/\s+/g, '').toUpperCase();
  const nameTerm = search.trim().toLocaleUpperCase('tr-TR');
  const rows = (data ?? []).filter((vehicle) =>
    (!status || vehicle.status === status) &&
    (!plateTerm || vehicle.plate.includes(plateTerm) || vehicle.name.toLocaleUpperCase('tr-TR').includes(nameTerm)));

  const columns: ColumnsType<Vehicle> = [
    {
      title: 'Plaka',
      dataIndex: 'plate',
      width: 130,
      fixed: 'left',
      sorter: (a, b) => a.plate.localeCompare(b.plate, 'tr'),
      render: (plate: string) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatPlate(plate)}</span>,
    },
    {
      title: 'Araç Kilometresi',
      dataIndex: 'odometerKm',
      width: 150,
      align: 'right',
      sorter: (a, b) => (a.odometerKm ?? -1) - (b.odometerKm ?? -1),
      render: (value: number | null) => (value === null ? EMPTY : `${km.format(value)} km`),
    },
    {
      title: 'Araç Tipi',
      dataIndex: 'type',
      width: 130,
      render: (type: Vehicle['type']) => (
        <Space size={8}>{TYPE_ICONS[type]}{vehicleTypes[type]}</Space>
      ),
    },
    { title: 'Araç İsmi', dataIndex: 'name', width: 160, ellipsis: true },
    {
      title: 'Araç Takip Cihazı ID',
      dataIndex: 'trackingDeviceId',
      width: 170,
      ellipsis: true,
      render: (value: string | null) => value ?? EMPTY,
    },
    {
      title: 'Ekip',
      dataIndex: 'teamName',
      width: 170,
      ellipsis: true,
      render: (teamName: string | null, row) => (row.teamId ? <Link to={`/teams/${row.teamId}`}>{teamName}</Link> : EMPTY),
    },
    {
      title: 'İş Durumu',
      dataIndex: 'workStatus',
      width: 150,
      render: (value: Vehicle['workStatus']) => value
        ? <span className={`vehicle-work vehicle-work--${value.toLowerCase()}`}>{vehicleWorkStatuses[value]}</span>
        : EMPTY,
    },
    {
      title: 'Araç Durumu',
      dataIndex: 'status',
      width: 130,
      render: (value: Vehicle['status']) => vehicleStatuses[value],
    },
    {
      title: 'Araç Deposu',
      dataIndex: 'warehouseCode',
      width: 140,
      render: (code: string | null, row) => (row.warehouseId
        ? <Link to={`/inventory/warehouses/${row.warehouseId}`}>{code}</Link>
        : EMPTY),
    },
    {
      title: 'Yüklenici Bilgisi',
      dataIndex: 'contractor',
      width: 170,
      ellipsis: true,
      render: (value: string | null) => value ?? EMPTY,
    },
    {
      title: 'Oluşturulma',
      dataIndex: 'createdAt',
      width: 170,
      defaultSortOrder: 'descend',
      sorter: (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
      render: (value: string) => dayjs(value).format('DD-MM-YYYY HH:mm:ss'),
    },
    ...(canManage ? [{
      title: '',
      key: 'actions',
      width: 60,
      fixed: 'right' as const,
      render: (_: unknown, row: Vehicle) => (
        <Button type="text" size="small" icon={<EditOutlined />} aria-label={`${row.plate} aracını düzenle`}
          onClick={() => setEditing(row)} />
      ),
    }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Araçlar"
        extra={
          <Space wrap style={{ marginInlineStart: 'auto' }}>
            <Input
              allowClear
              aria-label="Araç ara"
              placeholder="Plaka veya araç ismi ara..."
              style={{ width: 220 }}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Select<Vehicle['status']>
              allowClear
              aria-label="Araç durumu filtresi"
              placeholder="Tüm durumlar"
              style={{ width: 160 }}
              options={Object.entries(vehicleStatuses).map(([value, label]) => ({ value: value as Vehicle['status'], label }))}
              value={status}
              onChange={setStatus}
            />
            <Button
              shape="circle"
              icon={<ReloadOutlined />}
              aria-label="Listeyi yenile"
              title="Listeyi yenile"
              loading={isFetching}
              onClick={() => void refetch()}
            />
            {canManage && (
              <Button type="primary" icon={<PlusOutlined />} iconPosition="end" onClick={() => setEditing('new')}>
                Araç Oluştur
              </Button>
            )}
          </Space>
        }
      />

      <Card className="page-card">
        {isError && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            message="Araçlar yüklenemedi."
            action={<Button size="small" onClick={() => void refetch()}>Tekrar dene</Button>}
          />
        )}
        <Table<Vehicle>
          className="data-grid"
          size="middle"
          rowKey="id"
          loading={isFetching}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 1800 }}
          pagination={{ pageSize: 20, hideOnSinglePage: true, showSizeChanger: false }}
          locale={{ emptyText: data?.length ? 'Filtreye uyan araç yok' : 'Henüz araç eklenmedi' }}
        />
      </Card>

      {editing && (
        <VehicleDialog
          vehicle={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void queryClient.invalidateQueries({ queryKey: vehiclesKey });
          }}
        />
      )}
    </>
  );
}
