import type { WorkOrderDetail } from '../types/work-order';
import WorkOrderMaterials from './inventory/WorkOrderMaterials';
import { Card, Tabs } from 'antd';
import { useWorkOrderAttachments, useWorkOrderComments } from '../hooks/useWorkOrderInteractions';
import WorkOrderAttachments from './WorkOrderAttachments';
import WorkOrderComments from './WorkOrderComments';

function tabLabel(label: string, count: number | undefined) {
  return `${label} (${count ?? '–'})`;
}

export default function WorkOrderInteractionTabs({ order }: { order: WorkOrderDetail }) {
  const workOrderId = order.id;
  const comments = useWorkOrderComments(workOrderId, 1);
  const attachments = useWorkOrderAttachments(workOrderId);

  return (
    <Card className="page-card" style={{ marginTop: 20 }}>
      <Tabs
        items={[
          {
            key: 'comments',
            label: tabLabel('Yorumlar', comments.data?.total),
            children: <WorkOrderComments workOrderId={workOrderId} firstPage={comments} />,
          },
          { key: 'materials', label: 'Malzemeler', children: <WorkOrderMaterials key={order.id} order={order} /> },
          {
            key: 'attachments',
            label: tabLabel('Ekler', attachments.data?.length),
            children: <WorkOrderAttachments workOrderId={workOrderId} query={attachments} />,
          },
        ]}
      />
    </Card>
  );
}
