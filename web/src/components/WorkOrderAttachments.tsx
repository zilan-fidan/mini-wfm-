import { DeleteOutlined, DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Flex, List, Popconfirm, Progress, Typography, Upload, type UploadProps } from 'antd';
import { useRef, useState } from 'react';
import { extractErrorMessage } from '../api/http';
import {
  deleteWorkOrderAttachment, downloadWorkOrderAttachment, uploadWorkOrderAttachment,
} from '../api/work-order-attachments.api';
import { useAuth } from '../auth/AuthContext';
import { useWorkOrderAttachments, workOrderAttachmentKey } from '../hooks/useWorkOrderInteractions';
import type { WorkOrderAttachment } from '../types/work-order';
import { formatDateTime } from '../utils/date';
import WorkOrderAttachmentPreview from './WorkOrderAttachmentPreview';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 10;
const FILE_SIGNATURES = [
  [0xff, 0xd8, 0xff],
  [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  [0x25, 0x50, 0x44, 0x46],
];
const numberFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} bayt`;
  if (bytes < 1024 * 1024) return `${numberFormat.format(bytes / 1024)} KB`;
  return `${numberFormat.format(bytes / (1024 * 1024))} MB`;
}

type Props = {
  workOrderId: number;
  query: ReturnType<typeof useWorkOrderAttachments>;
};

export default function WorkOrderAttachments({ workOrderId, query }: Props) {
  const { user, canPlan, canManage } = useAuth();
  const checkingFile = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const queryClient = useQueryClient();
  const { data, isPending, isError, refetch } = query;

  const refresh = () => queryClient.invalidateQueries({ queryKey: workOrderAttachmentKey(workOrderId) });
  const upload = useMutation({
    mutationFn: (file: File) => uploadWorkOrderAttachment(workOrderId, file, setProgress),
    onSuccess: refresh,
    onError: (failure) => setError(extractErrorMessage(failure)),
    onSettled: () => { checkingFile.current = false; },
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

  const beforeUpload: NonNullable<UploadProps['beforeUpload']> = async (file) => {
    if (busy || full || checkingFile.current) return Upload.LIST_IGNORE;
    setError(null);
    if (file.size > MAX_FILE_SIZE) {
      setError('Dosya en fazla 5 MB olabilir');
      return Upload.LIST_IGNORE;
    }

    checkingFile.current = true;
    try {
      const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      if (FILE_SIGNATURES.some((signature) => signature.every((byte, index) => bytes[index] === byte))) {
        return true;
      }
      setError('Desteklenmeyen dosya türü. JPEG, PNG veya PDF seçin.');
    } catch {
      setError('Dosya okunamadı. Tekrar seçin.');
    }
    checkingFile.current = false;
    return Upload.LIST_IGNORE;
  };

  const customRequest: NonNullable<UploadProps['customRequest']> = ({ file, onSuccess, onError }) => {
    setProgress(0);
    upload.mutate(file as File, {
      onSuccess: (item) => onSuccess?.(item),
      onError: (failure) => onError?.(failure),
    });
  };

  return (
    <Flex vertical gap={12}>
      {canPlan && (
        <>
          <Upload.Dragger
            name="file"
            multiple={false}
            showUploadList={false}
            disabled={busy || full}
            beforeUpload={beforeUpload}
            customRequest={customRequest}
          >
            <p className="ant-upload-drag-icon"><InboxOutlined /></p>
            <p className="ant-upload-text">Dosyayı sürükleyin veya seçin</p>
            <p className="ant-upload-hint">
              {full ? 'Bir iş emrine en fazla 10 dosya eklenebilir.' : 'JPEG, PNG veya PDF · En fazla 5 MB'}
            </p>
          </Upload.Dragger>
          {upload.isPending && (
            <Flex vertical gap={4} role="status" aria-label="Dosya yükleme ilerlemesi">
              <Typography.Text type="secondary">
                {progress === 100 ? 'Dosya kaydediliyor…' : 'Dosya yükleniyor…'}
              </Typography.Text>
              <Progress percent={progress} status="active" />
            </Flex>
          )}
        </>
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
                  <WorkOrderAttachmentPreview attachment={attachment} />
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
  );
}
