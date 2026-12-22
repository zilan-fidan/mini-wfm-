import { ConfigProvider } from 'antd';
import trTR from 'antd/locale/tr_TR';
import { lazy, Suspense, useLayoutEffect, useState } from 'react';
import { Navigate, Route, Routes, useSearchParams } from 'react-router';
import { GuestOnly, RequireAuth } from './auth/RequireAuth';
import RequireRole from './auth/RequireRole';
import MainLayout from './layouts/MainLayout';
import PageLoading from './components/PageLoading';

import { appTheme, invertedAppTheme } from './theme/theme';

// Sayfalar ayrı dosyalara bölünür ve yalnızca açıldıklarında indirilir; ilk açılışta
// harita (Leaflet), grafikler ve envanter ekranlarının kodu yüklenmez.
const AccountNotificationsPage = lazy(() => import('./pages/AccountNotificationsPage'));
const AccountsPage = lazy(() => import('./pages/AccountsPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const MapPage = lazy(() => import('./pages/MapPage'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const WarehouseDetailPage = lazy(() => import('./pages/WarehouseDetailPage'));
const MaterialDetailPage = lazy(() => import('./pages/MaterialDetailPage'));
const StockMovementsPage = lazy(() => import('./pages/StockMovementsPage'));
const LeavesPage = lazy(() => import('./pages/LeavesPage'));
const LoginPage = lazy(() => import('./pages/LoginPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const ShiftsPage = lazy(() => import('./pages/ShiftsPage'));
const TeamDetailPage = lazy(() => import('./pages/TeamDetailPage'));
const TeamsPage = lazy(() => import('./pages/TeamsPage'));
const VehiclesPage = lazy(() => import('./pages/VehiclesPage'));
const WorkOrderDetailPage = lazy(() => import('./pages/WorkOrderDetailPage'));
const WorkOrdersPage = lazy(() => import('./pages/WorkOrdersPage'));
const WorkforceUserDetailPage = lazy(() => import('./pages/WorkforceUserDetailPage'));
const WorkforceUsersPage = lazy(() => import('./pages/WorkforceUsersPage'));

const COLOR_MODE_KEY = 'mini-wfm:color-mode';

function InventoryEntry() {
  const [params] = useSearchParams();
  const section = params.get('tab') === 'materials' ? 'materials' : 'warehouses';
  return <Navigate replace to={`/inventory/${section}`} />;
}

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem(COLOR_MODE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  useLayoutEffect(() => {
    document.documentElement.dataset.colorMode = darkMode ? 'dark' : 'light';
    try {
      localStorage.setItem(COLOR_MODE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Tema, tarayıcıda depolama kapalıyken de geçerli oturumda çalışır.
    }
  }, [darkMode]);

  return (
    <ConfigProvider locale={trTR} theme={darkMode ? invertedAppTheme : appTheme}>
      {/* Giriş sayfası gibi MainLayout dışındaki sayfalar için; layout içindekiler kendi Suspense'ini kullanır */}
      <Suspense fallback={<PageLoading fullScreen />}>
        <Routes>
          <Route element={<GuestOnly />}>
            <Route path="/login" element={<LoginPage />} />
          </Route>

          {/* Bilinmeyen adresler (404) dahil her şey giriş gerektirir */}
          <Route element={<RequireAuth />}>
            <Route element={<MainLayout darkMode={darkMode} onDarkModeChange={setDarkMode} />}>
              <Route index element={<DashboardPage />} />
              <Route path="/map" element={<MapPage />} />
              <Route path="/work-orders" element={<WorkOrdersPage />} />
              <Route path="/work-orders/:id" element={<WorkOrderDetailPage />} />
              <Route path="/shifts" element={<ShiftsPage />} />
              <Route path="/leaves/:id?" element={<LeavesPage />} />
              <Route path="/inventory" element={<InventoryEntry />} />
              <Route path="/inventory/warehouses" element={<InventoryPage key="warehouses" activeTab="warehouses" />} />
              <Route path="/inventory/warehouses/:id" element={<WarehouseDetailPage />} />
              <Route path="/inventory/materials" element={<InventoryPage key="materials" activeTab="materials" />} />
              <Route path="/inventory/materials/:id" element={<MaterialDetailPage />} />
              <Route path="/inventory/movements" element={<StockMovementsPage />} />
              <Route path="/teams" element={<TeamsPage />} />
              <Route path="/vehicles" element={<VehiclesPage />} />
              <Route path="/teams/:id" element={<TeamDetailPage />} />
              <Route path="/workforce-users" element={<WorkforceUsersPage />} />
              <Route path="/workforce-users/:id" element={<WorkforceUserDetailPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/me/notifications" element={<AccountNotificationsPage />} />
              <Route path="/notifications" element={<NotificationsPage />} />
              <Route element={<RequireRole roles={['ADMIN']} />}>
                <Route path="/accounts" element={<AccountsPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </ConfigProvider>
  );
}
