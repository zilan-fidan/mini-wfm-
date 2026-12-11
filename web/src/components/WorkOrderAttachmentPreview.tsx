import { FileImageOutlined, FilePdfOutlined } from '@ant-design/icons';
import { Image, Skeleton } from 'antd';
import { useEffect, useState } from 'react';
import { downloadWorkOrderAttachment } from '../api/work-order-attachments.api';
import type { WorkOrderAttachment } from '../types/work-order';

function AttachedImage({ attachment }: { attachment: WorkOrderAttachment }) {
  const [source, setSource] = useState<string | null | undefined>();

  useEffect(() => {
    const abort = new AbortController();
    let url: string | undefined;

    void downloadWorkOrderAttachment(attachment.workOrderId, attachment.id, abort.signal)
      .then((blob) => {
        if (abort.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setSource(url);
      })
      .catch(() => {
        if (!abort.signal.aborted) setSource(null);
      });

    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attachment.workOrderId, attachment.id]);

  if (source === undefined) return <Skeleton.Image active style={{ width: 56, height: 56 }} />;
  if (source === null) return <FileImageOutlined title="Görsel önizlenemedi" style={{ fontSize: 24 }} />;

  return (
    <Image
      src={source}
      alt={attachment.originalName}
      width={56}
      height={56}
      style={{ objectFit: 'cover', borderRadius: 6 }}
      preview={{ mask: 'Büyüt' }}
    />
  );
}

export default function WorkOrderAttachmentPreview({ attachment }: { attachment: WorkOrderAttachment }) {
  if (attachment.mimeType === 'application/pdf') {
    return <FilePdfOutlined title="PDF belgesi" style={{ fontSize: 24, color: '#c03b3b' }} />;
  }
  return <AttachedImage attachment={attachment} />;
}
