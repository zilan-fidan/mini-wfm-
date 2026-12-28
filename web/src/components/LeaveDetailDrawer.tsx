import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Descriptions, Drawer, Flex, Input, Modal, Popconfirm, Skeleton, message } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { extractErrorMessage } from '../api/http';
import { decideLeave, getLeave, LEAVE_TYPES, type Leave } from '../api/leaves.api';
import { formatDate, formatDateTime, ISTANBUL_TIME_ZONE } from '../utils/date';
import LeaveStatusTag from './LeaveStatusTag';

const decisionMessages = { approve: 'İzin onaylandı', reject: 'İzin reddedildi', cancel: 'İzin iptal edildi' };

export default function LeaveDetailDrawer({ id, canPlan, isAdmin, onClose }: { id: number; canPlan: boolean; isAdmin: boolean; onClose: () => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const queryClient = useQueryClient();
  const { data: leave, isPending, isError, error, refetch } = useQuery({
    queryKey: ['leaves', 'detail', id],
    queryFn: () => getLeave(id),
  });
  const decision = useMutation({
    mutationFn: (action: 'approve' | 'reject' | 'cancel') => decideLeave(id, action, action === 'reject' ? note.trim() : undefined),
    onSuccess: (updated, action) => {
      queryClient.setQueryData<Leave>(['leaves', 'detail', id], (previous) => ({ ...previous, ...updated }));
      message.success(decisionMessages[action]);
      setRejecting(false);
      setNote('');
      void queryClient.invalidateQueries({ queryKey: ['leaves', 'list'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: () => { void queryClient.invalidateQueries({ queryKey: ['leaves'] }); },
  });
  const today = dayjs().tz(ISTANBUL_TIME_ZONE).format('YYYY-MM-DD');
  const pending = leave?.status === 'PENDING';
  const canCancel = (canPlan && pending) || (isAdmin && leave?.status === 'APPROVED' && leave.startDate > today);
  const decisionError = decision.isError && <Alert type="error" showIcon message={extractErrorMessage(decision.error)} />;

  return (
    <Drawer open title={`İzin talebi #${id}`} onClose={onClose} width={520} styles={{ wrapper: { maxWidth: '100vw' } }}
      footer={leave && (canCancel || (isAdmin && pending)) && (
        <Flex gap={8} wrap justify="end">
          {canCancel && (
            <Popconfirm title="İzin talebi iptal edilsin mi?" okText="İptal et" cancelText="Vazgeç"
              onConfirm={() => decision.mutate('cancel')}>
              <Button disabled={decision.isPending}>Talebi iptal et</Button>
            </Popconfirm>
          )}
          {isAdmin && pending && (
            <>
              <Button danger disabled={decision.isPending} onClick={() => { decision.reset(); setRejecting(true); }}>
                Reddet
              </Button>
              <Popconfirm title="İzin talebi onaylansın mı?" okText="Onayla" cancelText="Vazgeç"
                onConfirm={() => decision.mutate('approve')}>
                <Button type="primary" disabled={decision.isPending}>Onayla</Button>
              </Popconfirm>
            </>
          )}
        </Flex>
      )}
    >
      {isPending && <Skeleton active />}
      {isError && <Alert showIcon type="error" message={extractErrorMessage(error)}
        action={<Button size="small" onClick={() => void refetch()}>Tekrar dene</Button>} />}
      {leave && (
        <Flex vertical gap={16}>
          {!rejecting && decisionError}
          <Descriptions column={1} bordered size="small" items={[
            { key: 'person', label: 'Personel', children: leave.workforceUser
              ? `${leave.workforceUser.firstname} ${leave.workforceUser.lastname}`
              : `Personel #${leave.workforceUserId}` },
            { key: 'status', label: 'Durum', children: <LeaveStatusTag status={leave.status} /> },
            { key: 'type', label: 'İzin türü', children: LEAVE_TYPES[leave.type] },
            { key: 'period', label: 'İzin tarihleri', children: `${formatDate(leave.startDate)} – ${formatDate(leave.endDate)}` },
            { key: 'workdays', label: 'İş günü', children: leave.workdays.toLocaleString('tr-TR') },
            { key: 'creator', label: 'Talebi giren', children: leave.createdBy?.username ?? `Hesap #${leave.createdById}` },
            { key: 'created', label: 'Talep zamanı', children: formatDateTime(leave.createdAt) },
            { key: 'reason', label: 'İzin nedeni', children: leave.reason || '—' },
            ...(leave.decidedAt ? [{ key: 'decided', label: 'Karar zamanı', children: formatDateTime(leave.decidedAt) }] : []),
            ...(leave.decisionNote ? [{ key: 'note', label: 'Karar notu', children: leave.decisionNote }] : []),
          ]} />
        </Flex>
      )}
      <Modal open={rejecting} title="İzin talebini reddet" okText="Reddet" cancelText="Vazgeç"
        okButtonProps={{ danger: true, disabled: !note.trim() || !pending }}
        confirmLoading={decision.isPending} closable={!decision.isPending}
        cancelButtonProps={{ disabled: decision.isPending }} maskClosable={!decision.isPending} keyboard={!decision.isPending}
        onCancel={() => { setRejecting(false); decision.reset(); }}
        onOk={() => decision.mutate('reject')}
      >
        <Flex vertical gap={12}>
          {decisionError}
          <label htmlFor="leave-rejection-note">Ret nedeni</label>
          <Input.TextArea id="leave-rejection-note" value={note} maxLength={500} showCount rows={3}
            onChange={(event) => setNote(event.target.value)} disabled={decision.isPending} />
        </Flex>
      </Modal>
    </Drawer>
  );
}
