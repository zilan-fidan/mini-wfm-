import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Flex, Input, List, Pagination, Popconfirm, Typography } from 'antd';
import { useEffect, useState } from 'react';
import {createWorkOrderComment, deleteWorkOrderComment, listWorkOrderComments, updateWorkOrderComment,} from '../api/work-orders.api';
import { useAuth } from '../auth/AuthContext';
import { formatDateTime } from '../utils/date';

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const commentLength = (body: string) => Array.from(body.trim()).length;
const validBody = (body: string) => commentLength(body) > 0 && commentLength(body) <= 2000;

export default function WorkOrderComments({ workOrderId }: { workOrderId: number }) {
  const { user, canPlan } = useAuth();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState('');
  const [edit, setEdit] = useState<{ id: number; body: string } | null>(null);
  const [now, setNow] = useState(Date.now);

  const queryKey = ['work-orders', 'comments', workOrderId];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: [...queryKey, page],
    queryFn: ({ signal }) => listWorkOrderComments(workOrderId, page, signal),
  });

  useEffect(() => {
    if (!canPlan) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [canPlan]);

  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const create = useMutation({
    mutationFn: (body: string) => createWorkOrderComment(workOrderId, body),
    onSuccess: async () => {
      setDraft('');
      await refresh();
      const current = queryClient.getQueryData<typeof data>([...queryKey, page]);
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
    <Card className="page-card" title="Yorumlar" style={{ marginTop: 20 }}>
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
              const canDelete = canEdit || user?.role === 'ADMIN';
              const editing = edit?.id === comment.id;

              return (
                <List.Item>
                  <Flex vertical gap={8} style={{ width: '100%' }}>
                    <Flex gap={8} align="baseline" wrap>
                      <Typography.Text strong style={{ color: 'var(--lilac-accent)' }}>
                        {comment.authorName}
                      </Typography.Text>
                      <Typography.Text type="secondary">
                        {formatDateTime(comment.createdAt)}{comment.edited && ' · Düzenlendi'}
                      </Typography.Text>
                    </Flex>
                    {editing ? (
                      <form onSubmit={(event) => {
                        event.preventDefault();
                        if (canEdit && validBody(edit.body) && !saving) update.mutate(edit);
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
                              disabled={!canEdit || !validBody(edit.body) || saving}>Kaydet</Button>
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
                      {canDelete && (
                        <Popconfirm title="Yorum silinsin mi?" okText="Sil" cancelText="Vazgeç"
                          onConfirm={() => remove.mutateAsync(comment.id)}>
                          <Button size="small" danger disabled={saving}>Sil</Button>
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
            onChange={(nextPage) => { setEdit(null); setPage(nextPage); }}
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
                placeholder="Yorum yazın"
                autoSize={{ minRows: 2, maxRows: 8 }}
                value={draft}
                disabled={saving}
                onChange={(event) => setDraft(event.target.value)}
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
    </Card>
  );
}
