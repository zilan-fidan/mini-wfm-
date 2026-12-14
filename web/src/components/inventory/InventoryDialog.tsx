import { useMutation } from '@tanstack/react-query';
import { Alert, Form, Modal, type FormInstance } from 'antd';
import type { ReactNode } from 'react';
import { extractErrorMessage } from '../../api/http';

type Props<Values extends object> = {
  title: string;
  form: FormInstance<Values>;
  initialValues?: Partial<Values>;
  save: (values: Values) => Promise<unknown>;
  onClose: () => void;
  onSaved: () => void;
  children: ReactNode;
};

export default function InventoryDialog<Values extends object>({
  title, form, initialValues, save, onClose, onSaved, children,
}: Props<Values>) {
  const mutation = useMutation({ mutationFn: save, onSuccess: onSaved });

  return (
    <Modal
      open title={title} okText="Kaydet" cancelText="Vazgeç"
      onOk={() => form.submit()} onCancel={onClose} confirmLoading={mutation.isPending}
      closable={!mutation.isPending} keyboard={!mutation.isPending} maskClosable={!mutation.isPending}
      cancelButtonProps={{ disabled: mutation.isPending }}
    >
      {mutation.isError && (
        <Alert type="error" showIcon message={extractErrorMessage(mutation.error)} style={{ marginBottom: 16 }} />
      )}
      <Form<Values> form={form} layout="vertical" initialValues={initialValues}
        disabled={mutation.isPending} onFinish={(values) => mutation.mutate(values)}>
        {children}
      </Form>
    </Modal>
  );
}
