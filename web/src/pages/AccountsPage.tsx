import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Avatar, Button, Card, Flex, Form, Input, Modal, Select, Switch, Table, Tag, Typography, message } from 'antd';
import { useState } from 'react';
import { createAccount, listAccounts, updateAccount } from '../api/accounts.api';
import { ROLE_COLORS, ROLE_LABELS, useAuth } from '../auth/AuthContext';
import PageHeader from '../components/PageHeader';
import StatusTag from '../components/StatusTag';
import type { Account, CreateAccountPayload, UpdateAccountPayload } from '../types/account';
import type { Role } from '../types/auth';
import { formatDateTime } from '../utils/date';

const ROLE_OPTIONS = (Object.keys(ROLE_LABELS) as Role[]).map((value) => ({
  value,
  label: ROLE_LABELS[value],
}));

const ROLE_HINTS: Record<Role, string> = {
  ADMIN: 'Her şeyi yönetir: hesaplar, ekipler, personeller dahil.',
  PLANNER: 'Vardiya ve iş emirlerini planlar; ekip/personel kayıtlarını görüntüler.',
  VIEWER: 'Yalnızca görüntüler; hiçbir kaydı değiştiremez.',
};

export default function AccountsPage() {
  const { user, logout } = useAuth();
  const [modal, modalContext] = Modal.useModal();
  const queryClient = useQueryClient();
  const [form] = Form.useForm<CreateAccountPayload>();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [editForm] = Form.useForm<Pick<Account, 'role' | 'isActive'> & { password?: string }>();
  const role = Form.useWatch('role', form);

  const { data, isFetching } = useQuery({ queryKey: ['accounts'], queryFn: listAccounts });

  const mutation = useMutation({
    mutationFn: createAccount,
    onSuccess: (account) => {
      message.success(`${account.username} hesabı oluşturuldu`);
      queryClient.invalidateQueries({ queryKey: ['accounts'] });
      setOpen(false);
    },
  });

  const update = useMutation({
    mutationFn: ({ id, changes }: { id: number; changes: UpdateAccountPayload }) => updateAccount(id, changes),
    onSuccess: (account, { changes }) => {
      setEditing(null);
      message.success(changes.revokeSessions ? 'Açık oturumlar kapatıldı' : 'Hesap güncellendi');
      if (account.id === user?.id) {
        logout();
      } else {
        void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      }
    },
  });

  return (
    <>
      {modalContext}
      <PageHeader
        title="Hesaplar"
        subtitle="Uygulamaya giriş yapabilen kullanıcılar"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              form.resetFields();
              setOpen(true);
            }}
          >
            Yeni Hesap
          </Button>
        }
      />

      <Card className="page-card">
        <Table className="data-grid" size="middle"
          rowKey="id"
          loading={isFetching}
          dataSource={data}
          pagination={false}
          scroll={{ x: 900 }}
          columns={[
            {
              title: 'Kullanıcı adı',
              dataIndex: 'username',
              sorter: (a, b) => a.username.localeCompare(b.username, 'tr'),
              render: (username: string) => (
                <Flex align="center" gap={10}>
                  <Avatar size="small" style={{ background: '#ECEBFA', color: 'var(--lilac-accent)', fontWeight: 700 }}>
                    {username.charAt(0).toUpperCase()}
                  </Avatar>
                  <Typography.Text strong>{username}</Typography.Text>
                  {username === user?.username && <Tag bordered={false}>Siz</Tag>}
                </Flex>
              ),
            },
            {
              title: 'Rol',
              dataIndex: 'role',
              width: 160,
              filters: ROLE_OPTIONS.map((o) => ({ text: o.label, value: o.value })),
              onFilter: (value, r) => r.role === value,
              render: (r: Role) => (
                <Tag color={ROLE_COLORS[r]} bordered={false}>
                  {ROLE_LABELS[r]}
                </Tag>
              ),
            },
            { title: 'Durum', dataIndex: 'isActive', width: 110, render: (v: boolean) => <StatusTag isActive={v} /> },
            { title: 'Oluşturulma', dataIndex: 'createdAt', width: 170, render: formatDateTime },
            {
              title: 'İşlemler',
              width: 235,
              render: (_value: unknown, account: Account) => (
                <Flex gap={4}>
                  <Button
                    type="link"
                    disabled={update.isPending}
                    onClick={() => {
                      editForm.setFieldsValue({ role: account.role, isActive: account.isActive, password: '' });
                      setEditing(account);
                    }}
                  >
                    Düzenle
                  </Button>
                  <Button
                    type="link"
                    disabled={update.isPending}
                    onClick={() => modal.confirm({
                      title: `${account.username} hesabının oturumları kapatılsın mı?`,
                      content: 'Hesap sahibi tekrar giriş yapabilir.',
                      okText: 'Oturumları kapat',
                      cancelText: 'İptal',
                      onOk: () => update.mutateAsync({ id: account.id, changes: { revokeSessions: true } }),
                    })}
                  >
                    Oturumları kapat
                  </Button>
                </Flex>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        open={open}
        title="Yeni Hesap"
        okText="Oluştur"
        cancelText="İptal"
        confirmLoading={mutation.isPending}
        onCancel={() => setOpen(false)}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ role: 'VIEWER' }}
          onFinish={(v) => mutation.mutate({ ...v, username: v.username.trim() })}
        >
          <Form.Item
            label="Kullanıcı adı"
            name="username"
            rules={[
              { required: true, whitespace: true, message: 'Kullanıcı adı zorunludur' },
              { max: 50, message: 'En fazla 50 karakter' },
            ]}
          >
            <Input maxLength={50} autoComplete="off" />
          </Form.Item>
          <Form.Item
            label="Şifre"
            name="password"
            rules={[
              { required: true, message: 'Şifre zorunludur' },
              { min: 8, message: 'Şifre en az 8 karakter olmalıdır' },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item label="Rol" name="role" rules={[{ required: true }]} extra={role && ROLE_HINTS[role as Role]}>
            <Select options={ROLE_OPTIONS} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        open={editing !== null}
        title={editing ? `Hesabı düzenle · ${editing.username}` : 'Hesabı düzenle'}
        okText="Kaydet"
        cancelText="İptal"
        confirmLoading={update.isPending}
        onCancel={() => setEditing(null)}
        onOk={() => editForm.submit()}
        forceRender
      >
        <Form
          form={editForm}
          layout="vertical"
          onFinish={({ role: nextRole, isActive, password }) => {
            if (!editing) return;
            const changes: UpdateAccountPayload = {};
            if (nextRole !== editing.role) changes.role = nextRole;
            if (isActive !== editing.isActive) changes.isActive = isActive;
            if (password) changes.password = password;
            if (Object.keys(changes).length === 0) {
              setEditing(null);
              return;
            }
            update.mutate({ id: editing.id, changes });
          }}
        >
          <Form.Item name="role" label="Rol" rules={[{ required: true }]}>
            <Select options={ROLE_OPTIONS} />
          </Form.Item>
          <Form.Item name="isActive" label="Hesap aktif" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item
            name="password"
            label="Yeni parola"
            extra="Parolayı değiştirmek için doldurun. Hesap değişiklikleri açık oturumları kapatır."
            rules={[
              { min: 8, message: 'Parola en az 8 karakter olmalıdır' },
              {
                validator: async (_rule, value?: string) => {
                  if (value && new TextEncoder().encode(value).length > 72) {
                    throw new Error('Parola UTF-8 olarak en fazla 72 bayt olabilir');
                  }
                },
              },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
