import { Form, Input, Select, Switch } from 'antd';
import { materialUnits, saveMaterial, type Material } from '../../api/inventory.api';
import InventoryDialog from './InventoryDialog';

type Values = Omit<Material, 'id'>;

export default function MaterialDialog({
  material, onClose, onSaved,
}: { material: Material | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<Values>();

  return (
    <InventoryDialog
      title={material ? 'Malzemeyi düzenle' : 'Yeni malzeme'}
      form={form}
      initialValues={material
        ? { code: material.code, name: material.name, unit: material.unit, isKit: material.isKit, active: material.active }
        : { active: true, isKit: false }}
      save={(values) => saveMaterial(values, material?.id)}
      onClose={onClose}
      onSaved={onSaved}
    >
      <Form.Item name="code" label="Malzeme kodu" rules={[{ required: true, whitespace: true }]}><Input maxLength={50} /></Form.Item>
      <Form.Item name="name" label="Malzeme adı" rules={[{ required: true, whitespace: true }]}><Input maxLength={200} /></Form.Item>
      <Form.Item name="unit" label="Birim" rules={[{ required: true }]}>
        <Select options={Object.entries(materialUnits).map(([value, label]) => ({ value, label }))} />
      </Form.Item>
      <Form.Item name="isKit" label="Kit" valuePropName="checked"><Switch /></Form.Item>
      <Form.Item name="active" label="Aktif" valuePropName="checked"><Switch /></Form.Item>
    </InventoryDialog>
  );
}
