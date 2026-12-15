import { Button, Flex, Form, InputNumber, Select } from 'antd';
import {
  replaceMaterialComponents, replaceMaterialSubstitutes,
  type ComponentInput,
} from '../../api/inventory.api';
import InventoryDialog from './InventoryDialog';

type ComponentForm = { components: ComponentInput[] };
type SubstituteForm = { substituteIds: number[] };
type Option = { value: number; label: string };

export function ComponentsDialog({
  id, components, options, onClose, onSaved,
}: { id: number; components: ComponentInput[]; options: Option[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<ComponentForm>();
  return (
    <InventoryDialog<ComponentForm>
      title="Kit bileşenlerini düzenle" form={form} initialValues={{ components }}
      save={({ components: rows }) => replaceMaterialComponents(id, rows)}
      onClose={onClose} onSaved={onSaved}
    >
      <Form.List name="components">
        {(fields, { add, remove }) => (
          <Flex vertical gap={12}>
            {fields.map(({ key, name, ...field }) => (
              <Flex key={key} align="start" gap={8} wrap>
                <Form.Item {...field} name={[name, 'componentId']} label="Bileşen" rules={[{ required: true }]}
                  style={{ flex: '1 1 170px', marginBottom: 0 }}>
                  <Select showSearch optionFilterProp="label" options={options} />
                </Form.Item>
                <Form.Item {...field} name={[name, 'quantity']} label="Miktar" rules={[
                  { required: true },
                  { validator: (_, quantity: number | undefined) => quantity == null || quantity > 0
                    ? Promise.resolve() : Promise.reject(new Error('Miktar sıfırdan büyük olmalı')) },
                ]} style={{ flex: '0 1 100px', marginBottom: 0 }}>
                  <InputNumber style={{ width: '100%' }} />
                </Form.Item>
                <Button danger style={{ marginTop: 30 }} onClick={() => remove(name)}>Kaldır</Button>
              </Flex>
            ))}
            <Button type="dashed" onClick={() => add()} block>Bileşen ekle</Button>
          </Flex>
        )}
      </Form.List>
    </InventoryDialog>
  );
}

export function SubstitutesDialog({
  id, ids, options, onClose, onSaved,
}: { id: number; ids: number[]; options: Option[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm<SubstituteForm>();
  return (
    <InventoryDialog<SubstituteForm>
      title="Muadilleri düzenle" form={form} initialValues={{ substituteIds: ids }}
      save={({ substituteIds }) => replaceMaterialSubstitutes(id, substituteIds)}
      onClose={onClose} onSaved={onSaved}
    >
      <Form.Item name="substituteIds" label="Muadil malzemeler">
        <Select mode="multiple" allowClear optionFilterProp="label" options={options} />
      </Form.Item>
    </InventoryDialog>
  );
}
