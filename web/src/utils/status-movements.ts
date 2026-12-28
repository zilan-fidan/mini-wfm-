import type { WorkOrderHistoryItem, WorkOrderStatus } from '../types/work-order';

const CLOSED_STATUSES: WorkOrderStatus[] = ['COMPLETED', 'CANCELLED'];

export type StatusMovement = WorkOrderHistoryItem & {
  // Bu durumda kalınan aralık: başlangıç bu kaydın zamanı, bitiş bir sonraki değişikliğin zamanı
  startAt: string;
  endAt: string | null;
  // Henüz bir sonraki duruma geçilmedi ve iş emri kapanmadı: süre şu ana kadar sayılır
  ongoing: boolean;
  durationMs: number | null;
};

// Geçmiş kayıtlarını eskiden yeniye sıralar ve her durumun ne kadar sürdüğünü hesaplar.
// Kapanış durumları (tamamlandı/iptal) son durumdur; onlar için süre hesaplanmaz.
export function buildStatusMovements(history: WorkOrderHistoryItem[], now: Date): StatusMovement[] {
  const sorted = [...history].sort((a, b) =>
    Date.parse(a.changedAt) - Date.parse(b.changedAt) || a.id - b.id);

  return sorted.map((item, index) => {
    const next = sorted[index + 1];
    const startMs = Date.parse(item.changedAt);
    if (next) {
      return { ...item, startAt: item.changedAt, endAt: next.changedAt, ongoing: false,
        durationMs: Math.max(0, Date.parse(next.changedAt) - startMs) };
    }
    if (CLOSED_STATUSES.includes(item.toStatus)) {
      return { ...item, startAt: item.changedAt, endAt: null, ongoing: false, durationMs: null };
    }
    return { ...item, startAt: item.changedAt, endAt: null, ongoing: true,
      durationMs: Math.max(0, now.getTime() - startMs) };
  });
}

// "3 gün 4 sa", "2 sa 15 dk", "45 dk", "1 dk'dan az"
export function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 1) return "1 dk'dan az";
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return hours > 0 ? `${days} gün ${hours} sa` : `${days} gün`;
  if (hours > 0) return minutes > 0 ? `${hours} sa ${minutes} dk` : `${hours} sa`;
  return `${minutes} dk`;
}
