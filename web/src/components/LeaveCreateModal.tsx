import { useMutation } from '@tanstack/react-query';
import { Alert, DatePicker, Form, Input, Modal, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { extractErrorMessage } from '../api/http';
import { createLeave, LEAVE_TYPES, type LeavePayload } from '../api/leaves.api';
import { ISTANBUL_TIME_ZONE } from '../utils/date';
import WorkforceUserSelect from './WorkforceUserSelect';

type Values = Pick<LeavePayload, 'workforceUserId' | 'type' | 'reason'> & { range: [Dayjs, Dayjs] };

export default function LeaveCreateModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const [form] = Form.useForm<Values>();
  const today = dayjs().tz(ISTANBUL_TIME_ZONE).format('YYYY-MM-DD');
  const mutation = useMutation({
    mutationFn: ({ range, reason, ...values }: Values) => createLeave({
      ...values, startDate: range[0].format('YYYY-MM-DD'), endDate: range[1].format('YYYY-MM-DD'),
      reason: reason?.trim() || undefined,
    }),
    onSuccess: ({ id }) => onCreated(id),
  });

  return (
    <Modal open title="Yeni izin talebi" okText="Talep oluştur" cancelText="Vazgeç"
      onOk={() => form.submit()} onCancel={onClose} confirmLoading={mutation.isPending}
      cancelButtonProps={{ disabled: mutation.isPending }} closable={!mutation.isPending} maskClosable={!mutation.isPending} keyboard={!mutation.isPending}
    >
      {mutation.isError && <Alert type="error" showIcon message={extractErrorMessage(mutation.error)} style={{ marginBottom: 16 }} />}
      <Form form={form} layout="vertical" onFinish={(values) => mutation.mutate(values)} disabled={mutation.isPending}>
        <Form.Item label="Personel" name="workforceUserId" rules={[{ required: true, message: 'Personel seçin' }]}>
          <WorkforceUserSelect onlyActive />
        </Form.Item>
        <Form.Item label="İzin türü" name="type" rules={[{ required: true, message: 'İzin türü seçin' }]}>
          <Select options={Object.entries(LEAVE_TYPES).map(([value, label]) => ({ value, label }))} />
        </Form.Item>
        <Form.Item label="İzin tarihleri" name="range" rules={[
          { required: true, message: 'Başlangıç ve bitiş tarihini seçin' },
          {
            validator: (_, range: Values['range'] | undefined) => range && range[1].diff(range[0], 'day') >= 31
              ? Promise.reject(new Error('İzin aralığı 31 günü aşamaz'))
              : Promise.resolve(),
          },
        ]}>
          <DatePicker.RangePicker placeholder={['Başlangıç tarihi', 'Bitiş tarihi']} format="DD.MM.YYYY" style={{ width: '100%' }}
            disabledDate={(date) => date.format('YYYY-MM-DD') < today} />
        </Form.Item>
        <Form.Item label="İzin nedeni" name="reason" style={{ marginBottom: 0 }}>
          <Input.TextArea maxLength={500} showCount rows={3} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
