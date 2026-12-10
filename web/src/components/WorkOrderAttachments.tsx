import { DeleteOutlined, DownloadOutlined, FileOutlined, UploadOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Flex, List, Popconfirm, Typography } from 'antd';
import { useRef, useState } from 'react';
import { extractErrorMessage } from '../api/http';
import {
  deleteWorkOrderAttachment, downloadWorkOrderAttachment, listWorkOrderAttachments, uploadWorkOrderAttachment,
} from '../api/work-order-attachments.api';
import { useAuth } from '../auth/AuthContext';
import type { WorkOrderAttachment } from '../types/work-order';
import { formatDateTime } from '../utils/date';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 10;
const numberFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} bayt`;
  if (bytes < 1024 * 1024) return `${numberFormat.format(bytes / 1024)} KB`;
  return `${numberFormat.format(bytes / (1024 * 1024))} MB`;
}

export default function WorkOrderAttachments({ workOrderId }: { workOrderId: number }) {
  const { user, canPlan, canManage } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const queryKey = ['work-orders', 'attachments', workOrderId];
  const { data, isPending, isError, refetch } = useQuery({
    queryKey,
    queryFn: ({ signal }) => listWorkOrderAttachments(workOrderId, signal),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const upload = useMutation({
    mutationFn: (file: File) => uploadWorkOrderAttachment(workOrderId, file),
    onSuccess: refresh,
    onError: (failure) => setError(extractErrorMessage(failure)),
  });
  const remove = useMutation({
    mutationFn: (attachmentId: number) => deleteWorkOrderAttachment(workOrderId, attachmentId),
    onSuccess: refresh,
    onError: (failure) => setError(extractErrorMessage(failure)),
  });
  const download = useMutation({
    mutationFn: async (attachment: WorkOrderAttachment) => {
      const file = await downloadWorkOrderAttachment(workOrderId, attachment.id);
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = attachment.originalName.replace(/[/\\]/g, '_');
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    onError: () => setError('Dosya indirilemedi. Tekrar deneyin.'),
  });

  const full = (data?.length ?? 0) >= MAX_FILES;
  const busy = upload.isPending || remove.isPending || download.isPending;

  function selectFile(file: File) {
    setError(null);
    if (file.size > MAX_FILE_SIZE) {
      setError('Dosya en fazla 5 MB olabilir');
      return;
    }
    upload.mutate(file);
  }

  return (
    <Card
      className="page-card"
      title="Dosya Ekleri"
      style={{ marginBlock: 20 }}
      extra={canPlan && (
        <>
          <input
            ref={inputRef}
            type="file"
            hidden
            accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) selectFile(file);
            }}
          />
          <Button
            icon={<UploadOutlined />}
            loading={upload.isPending}
            disabled={busy || full}
            onClick={() => inputRef.current?.click()}
          >
            Dosya yükle
          </Button>
        </>
      )}
    >
      <Flex vertical gap={12}>
        {canPlan && (
          <Typography.Text type="secondary">
            {full ? 'Bir iş emrine en fazla 10 dosya eklenebilir.' : 'JPEG, PNG veya PDF · Dosya başına en fazla 5 MB'}
          </Typography.Text>
        )}
        {error && <Alert type="error" showIcon message={error} />}
        {isError ? (
          <Alert
            type="error"
            showIcon
            message="Dosya ekleri yüklenemedi"
            action={<Button size="small" onClick={() => void refetch()}>Yeniden dene</Button>}
          />
        ) : (
          <List
            loading={isPending}
            dataSource={data ?? []}
            locale={{ emptyText: 'Henüz dosya eki yok' }}
            renderItem={(attachment) => (
              <List.Item key={attachment.id}>
                <Flex align="center" justify="space-between" gap={12} wrap style={{ width: '100%' }}>
                  <Flex align="start" gap={10} style={{ minWidth: 0 }}>
                    <FileOutlined aria-hidden />
                    <Flex vertical style={{ minWidth: 0 }}>
                      <Typography.Text strong style={{ overflowWrap: 'anywhere' }}>
                        {attachment.originalName}
                      </Typography.Text>
                      <Typography.Text type="secondary">
                        {formatFileSize(attachment.sizeBytes)} · {formatDateTime(attachment.createdAt)}
                      </Typography.Text>
                    </Flex>
                  </Flex>
                  <Flex gap={8} wrap>
                    <Button
                      size="small"
                      icon={<DownloadOutlined />}
                      disabled={busy}
                      loading={download.isPending && download.variables?.id === attachment.id}
                      onClick={() => {
                        setError(null);
                        download.mutate(attachment);
                      }}
                    >
                      İndir
                    </Button>
                    {canPlan && (canManage || attachment.uploadedById === user?.id) && (
                      <Popconfirm
                        title="Dosya eki silinsin mi?"
                        okText="Sil"
                        cancelText="Vazgeç"
                        onConfirm={() => {
                          setError(null);
                          return remove.mutateAsync(attachment.id).catch(() => undefined);
                        }}
                      >
                        <Button
                          size="small"
                          icon={<DeleteOutlined />}
                          danger
                          disabled={busy}
                          loading={remove.isPending && remove.variables === attachment.id}
                        >
                          Sil
                        </Button>
                      </Popconfirm>
                    )}
                  </Flex>
                </Flex>
              </List.Item>
            )}
          />
        )}
      </Flex>
    </Card>
  );
}
