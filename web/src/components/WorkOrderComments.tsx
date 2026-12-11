import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Avatar, Button, Flex, Input, List, Pagination, Popconfirm, Typography } from 'antd';
import { useEffect, useState } from 'react';
import {createWorkOrderComment, deleteWorkOrderComment, updateWorkOrderComment,} from '../api/work-orders.api';
import { useAuth } from '../auth/AuthContext';
import { useWorkOrderComments, workOrderCommentKey } from '../hooks/useWorkOrderInteractions';
import { formatDateTime } from '../utils/date';

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const commentLength = (body: string) => Array.from(body.trim()).length;
const validBody = (body: string) => commentLength(body) > 0 && commentLength(body) <= 2000;

function formatCommentAge(createdAt: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 60000));
  if (minutes < 1) return 'az önce';
  if (minutes < 60) return `${minutes} dk önce`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} sa önce`;
  return `${Math.floor(minutes / 1440)} gün önce`;
}

type Props = {
  workOrderId: number;
  firstPage: ReturnType<typeof useWorkOrderComments>;
};

export default function WorkOrderComments({ workOrderId, firstPage }: Props) {
  const { user, canPlan } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [edit, setEdit] = useState<{ id: number; body: string } | null>(null);
  const [now, setNow] = useState(Date.now);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const queryKey = workOrderCommentKey(workOrderId);
  const laterPage = useWorkOrderComments(workOrderId, page, page !== 1);
  const { data, isPending, isError, refetch } = page === 1 ? firstPage : laterPage;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const create = useMutation({
    mutationFn: (body: string) => createWorkOrderComment(workOrderId, body),
    onSuccess: async () => {
      setDraft('');
      await refresh();
      const current = queryClient.getQueryData<typeof data>([...queryKey, 1]);
      if (current) setPage(Math.max(1, Math.ceil(current.total / current.limit)));
    },
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: string }) => updateWorkOrderComment(workOrderId, id, body),
    onSuccess: async () => {
      setEdit(null);
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => deleteWorkOrderComment(workOrderId, id),
    onSuccess: async (_, id) => {
      if (edit?.id === id) setEdit(null);
      if (data?.data.length === 1 && page > 1) setPage(page - 1);
      await refresh();
    },
  });
  const saving = create.isPending || update.isPending || remove.isPending;

  return (
    <Flex vertical gap={16}>
      {isError ? (
        <Alert
          type="error"
          showIcon
          message="Yorumlar yüklenemedi"
          action={<Button size="small" onClick={() => void refetch()}>Yeniden dene</Button>}
        />
      ) : (
        <List
          loading={isPending}
          dataSource={data?.data ?? []}
          locale={{ emptyText: 'Henüz yorum yok' }}
          renderItem={(comment) => {
            const canEdit = canPlan && user?.id === comment.authorId
              && now - Date.parse(comment.createdAt) <= EDIT_WINDOW_MS;
            const confirmingDelete = confirmDeleteId === comment.id;
            const editing = edit?.id === comment.id;

            return (
              <List.Item>
                <Flex vertical gap={8} style={{ width: '100%' }}>
                  <Flex gap={8} align="center" wrap>
                    <Avatar size="small" style={{ backgroundColor: 'var(--lilac-accent)', color: '#fff' }}>
                      {Array.from(comment.authorName.trim())[0]?.toLocaleUpperCase('tr-TR') || '?'}
                    </Avatar>
                    <Typography.Text strong style={{ color: 'var(--lilac-accent)' }}>
                      {comment.authorName}
                    </Typography.Text>
                    <Typography.Text type="secondary" title={formatDateTime(comment.createdAt)}>
                      {formatCommentAge(comment.createdAt, now)}{comment.edited && ' (düzenlendi)'}
                    </Typography.Text>
                  </Flex>
                  {editing ? (
                    <form onSubmit={(event) => {
                      event.preventDefault();
                      if (validBody(edit.body) && !saving) update.mutate(edit);
                    }}>
                      <Flex vertical gap={8}>
                        <Input.TextArea
                          aria-label="Yorumu düzenle"
                          autoSize={{ minRows: 2, maxRows: 8 }}
                          value={edit.body}
                          disabled={saving}
                          onChange={(event) => setEdit({ id: comment.id, body: event.target.value })}
                        />
                        {!canEdit && <Typography.Text type="secondary">Düzenleme süresi doldu.</Typography.Text>}
                        <Flex gap={8} wrap>
                          <Button size="small" htmlType="submit" type="primary" loading={update.isPending}
                            disabled={!validBody(edit.body) || saving}>Kaydet</Button>
                          <Button size="small" disabled={saving} onClick={() => setEdit(null)}>Vazgeç</Button>
                          <Typography.Text type={commentLength(edit.body) > 2000 ? 'danger' : 'secondary'}>
                            {commentLength(edit.body)} / 2.000
                          </Typography.Text>
                        </Flex>
                      </Flex>
                    </form>
                  ) : (
                    <Typography.Text style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                      {comment.body}
                    </Typography.Text>
                  )}
                  <Flex gap={8}>
                    {canEdit && !editing && (
                      <Button size="small" disabled={saving}
                        onClick={() => setEdit({ id: comment.id, body: comment.body })}>Düzenle</Button>
                    )}
                    {(canEdit || confirmingDelete) && (
                      <Popconfirm
                        title="Yorum silinsin mi?"
                        okText="Sil"
                        cancelText="Vazgeç"
                        open={confirmingDelete}
                        onOpenChange={(open) => setConfirmDeleteId(open ? comment.id : null)}
                        onConfirm={async () => {
                          try {
                            await remove.mutateAsync(comment.id);
                          } catch {
                            // HTTP istemcisi sunucunun 409 mesajını gösterir.
                          } finally {
                            setConfirmDeleteId(null);
                          }
                        }}
                      >
                        <Button size="small" danger disabled={saving || !canEdit}
                          style={{ visibility: canEdit ? undefined : 'hidden' }}>Sil</Button>
                      </Popconfirm>
                    )}
                  </Flex>
                </Flex>
              </List.Item>
            );
          }}
        />
      )}
      {data && (data.total > data.limit || page > 1) && (
        <Pagination
          current={page} pageSize={data.limit} total={data.total} showSizeChanger={false}
          disabled={saving}
          onChange={(nextPage) => { setEdit(null); setConfirmDeleteId(null); setPage(nextPage); }}
        />
      )}
      {canPlan && (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (validBody(draft) && !saving) create.mutate(draft);
        }}>
          <Flex vertical gap={8}>
            <Input.TextArea
              aria-label="Yeni yorum"
              aria-keyshortcuts="Control+Enter"
              placeholder="Yorum yazın"
              autoSize={{ minRows: 2, maxRows: 8 }}
              value={draft}
              disabled={saving}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && event.ctrlKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <Flex align="center" justify="space-between" gap={8} wrap>
              <Typography.Text type={commentLength(draft) > 2000 ? 'danger' : 'secondary'}>
                {commentLength(draft)} / 2.000
              </Typography.Text>
              <Button type="primary" htmlType="submit" loading={create.isPending} disabled={!validBody(draft) || saving}>
                Yorum gönder
              </Button>
            </Flex>
          </Flex>
        </form>
      )}
    </Flex>
  );
}
