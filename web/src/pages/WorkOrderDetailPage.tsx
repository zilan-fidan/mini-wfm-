import WorkOrderLocationDialog from '../components/WorkOrderLocationDialog';
import { CompassOutlined, EditOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Breadcrumb, Button, Card, Col, Descriptions, Flex, Result, Row, Skeleton, Space, Tabs, Typography } from 'antd';
import dayjs from 'dayjs';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { getTeam } from '../api/teams.api';
import { getWorkOrder, getWorkOrderHistory } from '../api/work-orders.api';
import { useAuth } from '../auth/AuthContext';
import NearbyStaffCard from '../components/NearbyStaffCard';
import PageHeader from '../components/PageHeader';
import StatusChangeModal from '../components/StatusChangeModal';
import WorkOrderInteractionTabs from '../components/WorkOrderInteractionTabs';
import WorkOrderNotifications from '../components/WorkOrderNotifications';
import WorkOrderStatusMovements from '../components/WorkOrderStatusMovements';
import WorkOrderFormModal from '../components/WorkOrderFormModal';
import WorkOrderMap from '../components/WorkOrderMap';
import { CircleMarker } from 'react-leaflet';
import { OverdueBadge, PriorityBadge, StatusBadge } from '../components/WorkOrderTags';
import { formatDateTime } from '../utils/date';
import { availableTransitions, type Transition } from '../utils/work-order';

const CLOSED = ['COMPLETED', 'CANCELLED'];

export default function WorkOrderDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, canPlan } = useAuth();
  const [editOpen, setEditOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [transition, setTransition] = useState<Transition | null>(null);

  const { data: wo, isLoading, isError } = useQuery({
    queryKey: ['work-orders', 'detail', id],
    queryFn: () => getWorkOrder(id!),
    enabled: !!id,
  });

  const { data: history, isLoading: historyLoading } = useQuery({
    queryKey: ['work-orders', 'history', id],
    queryFn: () => getWorkOrderHistory(id!),
    enabled: !!id,
  });

  // Detay cevabında yalnızca teamId var; adı için ekip okunur
  const { data: team } = useQuery({
    queryKey: ['teams', 'detail', String(wo?.teamId)],
    queryFn: () => getTeam(wo!.teamId!),
    enabled: !!wo?.teamId,
  });

  if (isError) {
    return (
      <Result
        status="404"
        title="İş emri bulunamadı"
        extra={
          <Button type="primary" onClick={() => navigate('/work-orders')}>
            Listeye dön
          </Button>
        }
      />
    );
  }

  const isOverdue = wo && !CLOSED.includes(wo.status) && dayjs(wo.dueAt).isBefore(dayjs());
  const canEditLocation = wo && (CLOSED.includes(wo.status) ? user?.role === 'ADMIN' : canPlan);
  const transitions = wo && user && canPlan ? availableTransitions(wo.status, user.role) : [];

  return (
    <>
      <Breadcrumb
        style={{ marginBottom: 16 }}
        items={[
          {
            title: <Link to="/work-orders">İş Emirleri</Link>,
          },
          { title: wo?.code ?? 'Yükleniyor...' },
        ]}
      />

      {isLoading || !wo ? (
        <Skeleton active />
      ) : (
        <>
          <PageHeader
            title={wo.title}
            subtitle={
              <Space size={6} wrap>
                <span>{wo.code}</span>
                <StatusBadge status={wo.status} />
                <PriorityBadge priority={wo.priority} />
                {isOverdue && <OverdueBadge />}
              </Space>
            }
            extra={
              canPlan && (
                <Space wrap>
                  {!CLOSED.includes(wo.status) && (
                    <Button icon={<EditOutlined />} onClick={() => setEditOpen(true)}>
                      Düzenle
                    </Button>
                  )}
                  {transitions.map((t, i) => (
                    <Button
                      key={t.to}
                      type={i === 0 ? 'primary' : 'default'}
                      danger={t.to === 'CANCELLED'}
                      onClick={() => setTransition(t)}
                    >
                      {t.action}
                    </Button>
                  ))}
                </Space>
              )
            }
          />

          <Row gutter={[20, 20]}>
            <Col xs={24} lg={15}>
              <Card className="page-card" title="Bilgiler">
                <Descriptions column={{ xs: 1, md: 2 }} colon={false} styles={{ label: { color: '#6b7389' } }}>
                  <Descriptions.Item label="Ekip">
                    {wo.teamId ? <Link to={`/teams/${wo.teamId}`}>{team?.name ?? `#${wo.teamId}`}</Link> : 'Atanmadı'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Son tarih">
                    <Typography.Text type={isOverdue ? 'danger' : undefined}>{formatDateTime(wo.dueAt)}</Typography.Text>
                  </Descriptions.Item>
                  <Descriptions.Item label="Oluşturulma">{formatDateTime(wo.createdAt)}</Descriptions.Item>
                  <Descriptions.Item label="Son güncelleme">{formatDateTime(wo.updatedAt)}</Descriptions.Item>
                  <Descriptions.Item label="Açıklama" span={2}>
                    {wo.description || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Adres" span="filled">
                    {wo.address || '-'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Saha konumu" span="filled">
                    <Flex wrap align="center" gap="small">
                      {wo.location ? (
                        <>
                          <span>{wo.location.lat.toFixed(5)}, {wo.location.lng.toFixed(5)}</span>
                          <Button
                            size="small"
                            icon={<CompassOutlined />}
                            href={`https://www.google.com/maps/dir/?${new URLSearchParams({
                              api: '1',
                              destination: `${wo.location.lat},${wo.location.lng}`,
                            })}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Yol tarifi al
                          </Button>
                        </>
                      ) : <Typography.Text type="secondary">Konum eklenmemiş</Typography.Text>}
                      {canEditLocation && (
                        <Button size="small" icon={<EditOutlined />} onClick={() => setLocationOpen(true)}>
                          {wo.location ? 'Konumu düzenle' : 'Konum ekle'}
                        </Button>
                      )}
                    </Flex>
                  </Descriptions.Item>
                </Descriptions>
                {wo.location && (
                  <WorkOrderMap size="detail" points={[[wo.location.lat, wo.location.lng]]}>
                    <CircleMarker center={[wo.location.lat, wo.location.lng]} radius={8} fillOpacity={0.9} />
                  </WorkOrderMap>
                )}
              </Card>
              <NearbyStaffCard workOrderId={wo.id} hasLocation={wo.location != null} />
            </Col>
            <Col xs={24} lg={9}>
              <WorkOrderInteractionTabs key={wo.id} order={wo} />
            </Col>
          </Row>

          <Card className="page-card" style={{ marginTop: 16 }}>
            <Tabs
              items={[
                {
                  key: 'status-movements',
                  label: 'Durum Hareketleri',
                  children: <WorkOrderStatusMovements history={history} loading={historyLoading} />,
                },
                {
                  key: 'notifications',
                  label: 'Bildirimler',
                  children: <WorkOrderNotifications workOrderId={wo.id} />,
                },
              ]}
            />
          </Card>

          {canEditLocation && locationOpen &&
            <WorkOrderLocationDialog order={wo} onClose={() => setLocationOpen(false)} />}
          {canPlan && (
            <>
              <WorkOrderFormModal open={editOpen} workOrder={wo} onClose={() => setEditOpen(false)} />
              <StatusChangeModal workOrder={wo} transition={transition} onClose={() => setTransition(null)} />
            </>
          )}
        </>
      )}
    </>
  );
}
