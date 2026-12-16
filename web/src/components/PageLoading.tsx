import { Flex, Spin } from 'antd';

// Sayfanın kodu indirilirken gösterilir (React.lazy + Suspense).
// fullScreen: layout dışındaki sayfalar (giriş) için tüm ekranı kaplar;
// aksi hâlde yalnızca içerik alanında görünür, menü ve üst bar yerinde kalır.
export default function PageLoading({ fullScreen = false }: { fullScreen?: boolean }) {
  return (
    <Flex align="center" justify="center" style={{ minHeight: fullScreen ? '100vh' : 320 }}>
      <Spin size="large" />
    </Flex>
  );
}
