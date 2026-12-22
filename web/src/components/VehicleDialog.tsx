import { useQuery } from '@tanstack/react-query';
import { Form, Input, InputNumber, Select } from 'antd';
import { listWarehouses, warehouseKey } from '../api/inventory.api';
import { saveVehicle, vehicleStatuses, vehicleTypes, type Vehicle, type VehicleInput } from '../api/vehicles.api';
import InventoryDialog from './inventory/InventoryDialog';
import TeamSelect from './TeamSelect';

type Values = Pick<VehicleInput, 'plate' | 'name' | 'type' | 'status'> & {
  odometerKm?: number | null;
  trackingDeviceId?: string;
  contractor?: string;
  teamId?: number;
  warehouseId?: number;
};

const toOptions = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const blankToNull = (value?: string) => (value?.trim() ? value.trim() : null);

export default function VehicleDialog({
  vehicle, onClose, onSaved,
}: { vehicle: Vehicle | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<Values>();
  const warehouses = useQuery({ queryKey: warehouseKey, queryFn: listWarehouses });
  const vehicleWarehouses = (warehouses.data ?? [])
    .filter(({ type }) => type === 'VEHICLE')
    .map(({ id, code, name }) => ({ value: id, label: `${code} · ${name}` }));

  return (
    <InventoryDialog
      title={vehicle ? 'Aracı düzenle' : 'Araç oluştur'}
      form={form}
      initialValues={vehicle ? {
        plate: vehicle.plate, name: vehicle.name, type: vehicle.type, status: vehicle.status,
        odometerKm: vehicle.odometerKm, trackingDeviceId: vehicle.trackingDeviceId ?? undefined,
        contractor: vehicle.contractor ?? undefined, teamId: vehicle.teamId ?? undefined,
        warehouseId: vehicle.warehouseId ?? undefined,
      } : { status: 'IN_SERVICE' }}
      save={(values) => saveVehicle({
        plate: values.plate,
        name: values.name,
        type: values.type,
        status: values.status,
        odometerKm: values.odometerKm ?? null,
        trackingDeviceId: blankToNull(values.trackingDeviceId),
        contractor: blankToNull(values.contractor),
        teamId: values.teamId ?? null,
        warehouseId: values.warehouseId ?? null,
      }, vehicle?.id)}
      onClose={onClose}
      onSaved={onSaved}
    >
      <Form.Item name="plate" label="Plaka" rules={[
        { required: true, whitespace: true, message: 'Plaka girin' },
        { pattern: /^\s*(0[1-9]|[1-7]\d|8[01])\s*[A-Za-z]{1,3}\s*\d{2,5}\s*$/, message: 'Örnek: 06 ABC 123 (Türkçe harf kullanılmaz)' },
      ]}>
        <Input maxLength={20} placeholder="06 ABC 123" />
      </Form.Item>
      <Form.Item name="name" label="Araç ismi" rules={[{ required: true, whitespace: true, message: 'Araç ismi girin' }]}>
        <Input maxLength={100} />
      </Form.Item>
      <Form.Item name="type" label="Araç tipi" rules={[{ required: true, message: 'Araç tipi seçin' }]}>
        <Select options={toOptions(vehicleTypes)} />
      </Form.Item>
      <Form.Item name="status" label="Araç durumu" rules={[{ required: true }]}>
        <Select options={toOptions(vehicleStatuses)} />
      </Form.Item>
      <Form.Item name="odometerKm" label="Araç kilometresi">
        <InputNumber min={0} max={10_000_000} precision={0} style={{ width: '100%' }} addonAfter="km" />
      </Form.Item>
      <Form.Item name="teamId" label="Ekip" extra="İş durumu, ekibin sahada devam eden işine göre hesaplanır.">
        <TeamSelect allowClear />
      </Form.Item>
      <Form.Item name="warehouseId" label="Araç deposu" extra="Araçta stok taşınıyorsa ilgili araç deposu.">
        <Select allowClear options={vehicleWarehouses} loading={warehouses.isPending} placeholder="Depo seçilmedi" />
      </Form.Item>
      <Form.Item name="trackingDeviceId" label="Araç takip cihazı ID"><Input maxLength={100} /></Form.Item>
      <Form.Item name="contractor" label="Yüklenici bilgisi"><Input maxLength={200} /></Form.Item>
    </InventoryDialog>
  );
}
