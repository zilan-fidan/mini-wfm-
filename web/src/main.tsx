import '@ant-design/v5-patch-for-react-19'; // antd statik metotları (Modal.success, message) React 19'da çalışsın
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import dayjs from 'dayjs';
import 'dayjs/locale/tr';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import AuthProvider from './auth/AuthProvider';
import './index.css';
// Tüm liste tablolarının ortak görünümü (className="data-grid")
import './components/DataGrid.css';

dayjs.locale('tr');

// Yeni sürüm yayınlandıktan sonra açık kalan sekme, artık sunucuda olmayan eski bir sayfa parçasını
// isteyebilir (404). Vite bu durumda "vite:preloadError" yayınlar; sayfayı bir kez yenilemek yeni
// index.html'i ve güncel parça adlarını getirir. Dağıtım gerçekten bozuksa sonsuz yenilemeye
// girmemek için kısa süre içinde ikinci kez yenilenmez; hata normal şekilde görünür.
const CHUNK_RELOAD_KEY = 'mini-wfm:chunk-reload-at';
window.addEventListener('vite:preloadError', (event) => {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) ?? 0);
    if (Date.now() - last < 10_000) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    return; // Depolama kapalıysa döngüyü önleyemeyiz; yenilemeden hatayı göster
  }
  event.preventDefault();
  window.location.reload();
});

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
