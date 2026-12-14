import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Drawer, Flex, Form, InputNumber, List, Select, Space, Table, message } from 'antd';
import { useState } from 'react';
import { extractErrorMessage } from '../../api/http';
import {
  listMaterialComponents, listMaterialSubstitutes, materialUnits, replaceMaterialComponents, replaceMaterialSubstitutes,
  type ComponentInput, type Material,
} from '../../api/inventory.api';
import { formatInventoryNumber } from './formatInventoryNumber';
import InventoryDialog from './InventoryDialog';

type ComponentForm = { components: ComponentInput[] };
type SubstituteForm = { substituteIds: number[] };
type Option = { value: number; label: string };

function ComponentsDialog({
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

function SubstitutesDialog({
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

export default function MaterialRelationsDrawer({
  material, materials, canManage, onClose,
}: { material: Material; materials: Material[]; canManage: boolean; onClose: () => void }) {
  const [editing, setEditing] = useState<'components' | 'substitutes'>();
  const queryClient = useQueryClient();
  const componentKey = ['inventory', 'components', material.id];
  const substituteKey = ['inventory', 'substitutes', material.id];
  const components = useQuery({
    queryKey: componentKey, queryFn: () => listMaterialComponents(material.id), enabled: material.isKit,
  });
  const substitutes = useQuery({ queryKey: substituteKey, queryFn: () => listMaterialSubstitutes(material.id) });
  const byId = new Map(materials.map((entry) => [entry.id, entry]));
  const label = (id: number) => {
    const item = byId.get(id);
    return item ? `${item.code} · ${item.name}` : `Malzeme #${id}`;
  };
  const options = materials.filter(({ id }) => id !== material.id).map(({ id }) => ({ value: id, label: label(id) }));
  const saved = () => {
    void queryClient.invalidateQueries({ queryKey: editing === 'components' ? componentKey : substituteKey });
    setEditing(undefined);
    message.success('Malzeme ilişkileri kaydedildi');
  };

  return (
    <Drawer open title={`${material.code} · ${material.name}`} onClose={onClose} width="min(680px, 100vw)">
      <Flex vertical gap={16}>
        {material.isKit && (
          <Card size="small" title="Kit bileşenleri" extra={canManage && (
            <Button size="small" disabled={!components.isSuccess} onClick={() => setEditing('components')}>Düzenle</Button>
          )}>
            {components.isError && (
              <Alert type="error" showIcon message={extractErrorMessage(components.error)}
                action={<Button size="small" onClick={() => void components.refetch()}>Tekrar dene</Button>} />
            )}
            <Table<ComponentInput> size="small" rowKey="componentId" pagination={false} scroll={{ x: 380 }}
              dataSource={components.data} loading={components.isFetching}
              locale={{ emptyText: 'Bu kite bileşen eklenmemiş' }}
              columns={[
                { title: 'Bileşen', dataIndex: 'componentId', render: label },
                { title: 'Miktar', dataIndex: 'quantity', render: (quantity: number, { componentId }) => {
                  const unit = byId.get(componentId)?.unit;
                  return <Space size={4}>{formatInventoryNumber(quantity)}{unit && materialUnits[unit]}</Space>;
                } },
              ]}
            />
          </Card>
        )}
        <Card size="small" title="Muadiller" extra={canManage && (
          <Button size="small" disabled={!substitutes.isSuccess} onClick={() => setEditing('substitutes')}>Düzenle</Button>
        )}>
          {substitutes.isError && (
            <Alert type="error" showIcon message={extractErrorMessage(substitutes.error)}
              action={<Button size="small" onClick={() => void substitutes.refetch()}>Tekrar dene</Button>} />
          )}
          <List<number> size="small" loading={substitutes.isFetching} dataSource={substitutes.data}
            locale={{ emptyText: 'Muadil malzeme yok' }} renderItem={(id) => <List.Item>{label(id)}</List.Item>} />
        </Card>
      </Flex>
      {canManage && editing === 'components' && components.data && <ComponentsDialog id={material.id}
        components={components.data} options={options} onClose={() => setEditing(undefined)} onSaved={saved} />}
      {canManage && editing === 'substitutes' && substitutes.data && <SubstitutesDialog id={material.id}
        ids={substitutes.data} options={options} onClose={() => setEditing(undefined)} onSaved={saved} />}
    </Drawer>
  );
}
