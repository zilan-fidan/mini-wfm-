import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, Empty, Flex, List, Spin, Tabs, Tree, type TreeDataNode } from 'antd';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { extractErrorMessage } from '../api/http';
import {
  getBom, getImpact, getMaterial, graphKey, inventoryId, listMaterialComponents, listMaterialSubstitutes,
  listMaterials, materialKey, materialUnits, type ComponentInput, type Material,
} from '../api/inventory.api';
import { ComponentsDialog, SubstitutesDialog } from '../components/inventory/MaterialRelationDialogs';
import { formatInventoryNumber } from '../components/inventory/formatInventoryNumber';
import { useAuth } from '../auth/AuthContext';
import PageHeader from '../components/PageHeader';

const treesKey = ['inventory', 'kit-tree'];

async function loadTree(id: number, catalog: Map<number, Material>) {
  const tree = new Map<number, ComponentInput[]>();
  const seen = new Set([id]);
  let level = [id];
  while (level.length) {
    const current = await Promise.all(level.map(async (kitId) => [kitId, await listMaterialComponents(kitId)] as const));
    level = [];
    for (const [kitId, components] of current) {
      tree.set(kitId, components);
      for (const { componentId } of components) {
        if (!seen.has(componentId) && catalog.get(componentId)?.isKit) {
          seen.add(componentId);
          level.push(componentId);
        }
      }
    }
  }
  return tree;
}

function MaterialDetails({ id }: { id: number }) {
  const { canManage } = useAuth();
  const client = useQueryClient();
  const [tab, setTab] = useState('contents');
  const [editing, setEditing] = useState(false);
  const material = useQuery({ queryKey: [...materialKey, id], queryFn: () => getMaterial(id) });
  const catalog = useQuery({ queryKey: materialKey, queryFn: listMaterials });
  const byId = new Map(catalog.data?.map((item) => [item.id, item]));
  const tree = useQuery({ queryKey: [...treesKey, id], queryFn: () => loadTree(id, byId),
    enabled: tab === 'contents' && !!material.data?.isKit && catalog.isSuccess });
  const bom = useQuery({ queryKey: [...graphKey, 'bom', id], queryFn: () => getBom(id),
    enabled: tab === 'contents' && !!material.data?.isKit });
  const substitutes = useQuery({ queryKey: ['inventory', 'substitutes', id], queryFn: () => listMaterialSubstitutes(id),
    enabled: tab === 'substitutes' && material.isSuccess });
  const impact = useQuery({ queryKey: [...graphKey, 'impact', id], queryFn: () => getImpact(id),
    enabled: tab === 'impact' && material.isSuccess });
  const label = (itemId: number) => {
    const item = byId.get(itemId);
    return item ? `${item.code} · ${item.name}` : `#${itemId}`;
  };
  function nodes(kitId: number, path: number[]): TreeDataNode[] {
    return (tree.data?.get(kitId) ?? []).map(({ componentId, quantity }) => {
      const unit = byId.get(componentId)?.unit;
      const next = [...path, componentId];
      return {
        key: next.join('/'),
        title: `${label(componentId)} · ${formatInventoryNumber(quantity)}${unit ? ' ' + materialUnits[unit] : ''}`,
        children: path.includes(componentId) ? [] : nodes(componentId, next),
      };
    });
  }

  function saved() {
    setEditing(false);
    void client.invalidateQueries({ queryKey: treesKey });
    void client.invalidateQueries({ queryKey: ['inventory', 'substitutes', id] });
    void client.invalidateQueries({ queryKey: graphKey });
  }

  const options = catalog.data?.filter((item) => item.id !== id).map((item) => ({ value: item.id, label: label(item.id) })) ?? [];
  const error = material.error ?? catalog.error ?? (tab === 'contents' ? tree.error ?? bom.error : tab === 'substitutes' ? substitutes.error : impact.error);

  return <>
    <PageHeader title={material.data ? `${material.data.code} · ${material.data.name}` : 'Malzeme'}
      extra={<Link to="/inventory/materials">Malzemeler</Link>} />
    {error && <Alert type="error" showIcon message={extractErrorMessage(error)} />}
    {material.isPending && <Spin />}
    {material.data && <Card className="page-card">
      <Tabs activeKey={tab} onChange={(key) => { setEditing(false); setTab(key); }} items={[
        { key: 'contents', label: 'İçerik', children: material.data.isKit ? <Flex vertical gap={12}>
          {canManage && <Button style={{ alignSelf: 'start' }} disabled={!tree.isSuccess || !catalog.isSuccess} onClick={() => setEditing(true)}>Bileşenleri düzenle</Button>}
          <Flex gap={16} wrap>
            <Card size="small" title="Kit ağacı" style={{ flex: '1 1 300px' }} loading={tree.isLoading}>
              {tree.isSuccess && <Tree defaultExpandAll selectable={false} treeData={[
                { key: String(id), title: label(id), children: nodes(id, [id]) },
              ]} />}
            </Card>
            <Card size="small" title="Toplam alt malzeme" style={{ flex: '1 1 260px' }} loading={bom.isLoading}>
              {bom.isSuccess && <List dataSource={bom.data.components} locale={{ emptyText: 'Alt malzeme yok' }}
                renderItem={(line) => <List.Item>{line.material.code} · {formatInventoryNumber(line.quantity)} {materialUnits[line.material.unit]}</List.Item>} />}
            </Card>
          </Flex>
        </Flex> : <Empty description="Bu malzeme bir kit değil" /> },
        { key: 'substitutes', label: 'Muadiller', children: <>
          {canManage && <Button disabled={!substitutes.isSuccess || !catalog.isSuccess} onClick={() => setEditing(true)}>Muadilleri düzenle</Button>}
          <List loading={substitutes.isFetching} dataSource={substitutes.data} locale={{ emptyText: 'Muadil malzeme yok' }}
            renderItem={(itemId) => <List.Item><Link to={`/inventory/materials/${itemId}`}>{label(itemId)}</Link></List.Item>} />
        </> },
        { key: 'impact', label: 'Etki', children: <Spin spinning={impact.isFetching}>
          {impact.data && <Flex gap={16} wrap>
            <Card size="small" title="İçeren kitler" style={{ flex: '1 1 250px' }}>
              <List dataSource={impact.data.kits} locale={{ emptyText: 'Bu malzemeyi içeren kit yok' }}
                renderItem={(kit) => <List.Item><Link to={`/inventory/materials/${kit.id}`}>{kit.code}</Link> · {kit.steps} adım</List.Item>} />
            </Card>
            <Card size="small" title={`Açık iş emirleri · Toplam ${formatInventoryNumber(impact.data.totalQuantity)}`} style={{ flex: '1 1 300px' }}>
              <List dataSource={impact.data.workOrders} locale={{ emptyText: 'Açık iş emri ihtiyacı yok' }}
                renderItem={(order) => <List.Item><List.Item.Meta
                  title={<Link to={`/work-orders/${order.id}`}>{order.code} · {formatInventoryNumber(order.quantity)}</Link>}
                  description={order.via.map((line) => `${line.direct ? 'Doğrudan' : line.material.code} · ${formatInventoryNumber(line.quantity)}`).join(', ')} /></List.Item>} />
            </Card>
          </Flex>}
        </Spin> },
      ]} />
    </Card>}
    {canManage && editing && tab === 'contents' && tree.isSuccess && <ComponentsDialog id={id}
      components={tree.data.get(id) ?? []} options={options} onClose={() => setEditing(false)} onSaved={saved} />}
    {canManage && editing && tab === 'substitutes' && substitutes.isSuccess && <SubstitutesDialog id={id}
      ids={substitutes.data} options={options} onClose={() => setEditing(false)} onSaved={saved} />}
  </>;
}

export default function MaterialDetailPage() {
  const id = inventoryId(useParams().id);
  return id ? <MaterialDetails key={id} id={id} /> : <Alert type="error" message="Geçersiz malzeme kimliği" />;
}
