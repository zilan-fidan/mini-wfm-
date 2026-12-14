import { Form, Input, InputNumber, Select, Switch } from 'antd';
import { saveWarehouse, warehouseTypes, type Warehouse } from '../../api/inventory.api';
import TeamSelect from '../TeamSelect';
import InventoryDialog from './InventoryDialog';

type Values = Pick<Warehouse, 'code' | 'name' | 'type' | 'active'> & {
  teamId?: number;
  lat?: number;
  lng?: number;
};

export default function WarehouseDialog({
  warehouse, onClose, onSaved,
}: { warehouse: Warehouse | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<Values>();
  const type = Form.useWatch('type', form) ?? warehouse?.type;
  const coordinatesRequired = type !== 'VEHICLE';

  return (
    <InventoryDialog
      title={warehouse ? 'Depoyu düzenle' : 'Yeni depo'}
      form={form}
      initialValues={warehouse ? {
        code: warehouse.code, name: warehouse.name, type: warehouse.type, active: warehouse.active,
        teamId: warehouse.teamId ?? undefined, lat: warehouse.location?.lat, lng: warehouse.location?.lng,
      } : { active: true }}
      save={({ teamId, lat, lng, ...values }) => saveWarehouse({
        ...values, teamId: teamId ?? null, location: lat != null && lng != null ? { lat, lng } : null,
      }, warehouse?.id)}
      onClose={onClose}
      onSaved={onSaved}
    >
      <Form.Item name="code" label="Depo kodu" rules={[{ required: true, whitespace: true }]}><Input maxLength={50} /></Form.Item>
      <Form.Item name="name" label="Depo adı" rules={[{ required: true, whitespace: true }]}><Input maxLength={200} /></Form.Item>
      <Form.Item name="type" label="Depo türü" rules={[{ required: true }]}>
        <Select options={Object.entries(warehouseTypes).map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      <Form.Item name="teamId" label="Ekip" rules={[{ required: type === 'VEHICLE', message: 'Araç deposu için ekip seçin' }]}>
        <TeamSelect />
      </Form.Item>
      <Form.Item name="lat" label="Enlem" dependencies={['lng']} rules={[
        ({ getFieldValue }) => ({ required: coordinatesRequired || getFieldValue('lng') != null, message: 'Enlem girin' }),
        { type: 'number', min: -90, max: 90, message: 'Enlem −90 ile 90 arasında olmalı' },
      ]}>
        <InputNumber min={-90} max={90} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item name="lng" label="Boylam" dependencies={['lat']} rules={[
        ({ getFieldValue }) => ({ required: coordinatesRequired || getFieldValue('lat') != null, message: 'Boylam girin' }),
        { type: 'number', min: -180, max: 180, message: 'Boylam −180 ile 180 arasında olmalı' },
      ]}>
        <InputNumber min={-180} max={180} style={{ width: '100%' }} />
      </Form.Item>
      <Form.Item name="active" label="Aktif" valuePropName="checked"><Switch /></Form.Item>
    </InventoryDialog>
  );
}
