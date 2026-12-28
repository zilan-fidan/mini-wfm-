import { useQueryClient } from '@tanstack/react-query';
import { Form, Input, message } from 'antd';
import { useState } from 'react';
import { updateWorkOrder } from '../api/work-orders.api';
import type { WorkOrderDetail, WorkOrderLocation } from '../types/work-order';
import InventoryDialog from './inventory/InventoryDialog';
import WorkOrderLocationPicker from './WorkOrderLocationPicker';

type LocationFields = {
  location: WorkOrderLocation | null;
  address?: string;
  reason?: string;
};

export default function WorkOrderLocationDialog({ order, onClose }: {
  order: WorkOrderDetail;
  onClose: () => void;
}) {
  const [form] = Form.useForm<LocationFields>();
  const queryClient = useQueryClient();
  const reasonRequired = order.status === 'IN_PROGRESS' ||
    order.status === 'COMPLETED' || order.status === 'CANCELLED';
  const [initialVersion] = useState(order.version);

  return <InventoryDialog
    title={order.location ? 'Saha konumunu düzenle' : 'Saha konumu ekle'}
    form={form}
    initialValues={{ location: order.location, address: order.address ?? '' }}
    save={({ location, address, reason }) => updateWorkOrder(order.id, {
      version: initialVersion,
      location,
      address: address?.trim() || null,
      locationReason: reason?.trim() || undefined,
    })}
    onClose={onClose}
    onSaved={() => {
      void queryClient.invalidateQueries({ queryKey: ['work-orders'] });
      message.success('Saha konumu güncellendi');
      onClose();
    }}
  >
    <Form.Item name="location" label="Saha konumu" rules={[{ required: true, message: 'Haritadan bir konum seçin' }]}>
      <WorkOrderLocationPicker allowRemove={false} onAddressSelect={(address) => form.setFieldValue('address', address)} />
    </Form.Item>
    <Form.Item name="address" label="Adres" rules={[{ max: 300 }]}>
      <Input maxLength={300} />
    </Form.Item>
    {reasonRequired && <Form.Item name="reason" label="Güncelleme gerekçesi"
      rules={[{ required: true, whitespace: true, message: 'Güncelleme gerekçesi girin' }, { max: 500 }]}>
      <Input.TextArea maxLength={500} rows={3} />
    </Form.Item>}
  </InventoryDialog>;
}
