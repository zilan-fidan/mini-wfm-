import { WorkOrderPriority } from '../../work-orders/enums/work-order-priority.enum';
import { WorkOrderStatus } from '../../work-orders/enums/work-order-status.enum';
import type { District } from '../istanbul-districts';

// NYC Open Data "311 Service Requests from 2010 to Present" (erm2-nwe9) kaydının kullanılan alanları.
export interface Nyc311Record {
  unique_key: string;
  created_date: string;
  closed_date?: string;
  resolution_action_updated_date?: string;
  complaint_type: string;
  descriptor?: string;
  status: string;
  resolution_description?: string;
  incident_address?: string;
  borough?: string;
  community_board?: string;
  latitude?: string;
  longitude?: string;
}

export const NYC311_SOURCE = 'nyc311';
export const NYC311_FIELDS: readonly (keyof Nyc311Record)[] = [
  'unique_key', 'created_date', 'closed_date', 'resolution_action_updated_date', 'complaint_type', 'descriptor',
  'status', 'resolution_description', 'incident_address', 'borough', 'community_board', 'latitude', 'longitude',
];

const HOUR_MS = 3_600_000;

// Saha ekibi işine karşılık gelen şikâyet türleri. Öncelik kaynak veride yok, türden türetilir.
export const COMPLAINT_TYPES: Readonly<Record<string, { label: string; priority: WorkOrderPriority }>> = {
  'Street Light Condition': { label: 'Sokak aydınlatması arızası', priority: WorkOrderPriority.MEDIUM },
  'Traffic Signal Condition': { label: 'Trafik sinyali arızası', priority: WorkOrderPriority.HIGH },
  'Street Condition': { label: 'Yol yüzeyi bozukluğu', priority: WorkOrderPriority.MEDIUM },
  'Sidewalk Condition': { label: 'Kaldırım hasarı', priority: WorkOrderPriority.LOW },
  'Curb Condition': { label: 'Bordür hasarı', priority: WorkOrderPriority.LOW },
  'Water Maintenance': { label: 'Su şebekesi arızası', priority: WorkOrderPriority.HIGH },
  'Sewer Maintenance': { label: 'Kanalizasyon ve yağmur suyu ızgarası sorunu', priority: WorkOrderPriority.HIGH },
  'Damaged Tree': { label: 'Hasarlı ağaç', priority: WorkOrderPriority.MEDIUM },
  'Dead/Dying Tree': { label: 'Kuruyan ağaç', priority: WorkOrderPriority.LOW },
  'Overgrown Tree/Branches': { label: 'Ağaç budama ihtiyacı', priority: WorkOrderPriority.LOW },
  'Street Sign - Damaged': { label: 'Hasarlı trafik levhası', priority: WorkOrderPriority.MEDIUM },
  'Street Sign - Missing': { label: 'Eksik trafik levhası', priority: WorkOrderPriority.MEDIUM },
  'Street Sign - Dangling': { label: 'Sarkan trafik levhası', priority: WorkOrderPriority.HIGH },
};

// Can veya trafik güvenliğini doğrudan etkileyen alt türler, türün önceliğinden bağımsız olarak acildir.
const URGENT_DESCRIPTOR =
  /water main break|no water|cave-in|has fallen down|leaning\/uprooted|^backup$|flooding|running full|^stop$|controller/i;

// Hedef tamamlanma süresi (saat): kaynakta son tarih olmadığı için öncelikten türetilir.
export const SLA_HOURS: Readonly<Record<WorkOrderPriority, number>> = {
  [WorkOrderPriority.URGENT]: 24,
  [WorkOrderPriority.HIGH]: 72,
  [WorkOrderPriority.MEDIUM]: 168,
  [WorkOrderPriority.LOW]: 336,
};

// Kapanış açıklaması işin yapılmadığını söylüyorsa iş emri iptal sayılır. İlk eşleşen kural kazanır.
const CANCELLATION_RULES: readonly { pattern: RegExp; reason: string; duplicate?: boolean }[] = [
  { pattern: /duplicate|previously (filed|reported)/i, reason: 'Mükerrer kayıt: aynı sorun daha önce bildirilmiş', duplicate: true },
  { pattern: /could not find|no indication|no sewer back ?up/i, reason: 'Bildirilen sorun yerinde tespit edilemedi' },
  { pattern: /no work is necessary|meets its standards|valid permit|temporary condition/i, reason: 'İnceleme yapıldı, müdahale gerekmedi' },
  { pattern: /property owners? must|inside condition|within the complainant/i, reason: 'Sorun mülk sahibinin sorumluluğunda' },
  { pattern: /requested the department of|referred to/i, reason: 'İş başka kuruma yönlendirildi' },
];

export interface StatusStep {
  fromStatus: WorkOrderStatus | null;
  toStatus: WorkOrderStatus;
  changedAt: Date;
  reason: string | null;
  // Adımın ekip bilgisiyle kaydedilip kaydedilmeyeceği (iş emri ekibe atanmışsa true).
  withTeam: boolean;
}

export interface WorkOrderPlan {
  externalId: string;
  label: string;
  description: string;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  assigned: boolean;
  createdAt: Date;
  updatedAt: Date;
  dueAt: Date;
  history: StatusStep[];
}

export interface MappedLocation {
  district: District;
  // Kaynaktaki mahalle kurulu: haritada bir küme oluşturur ve tek bir ekibe verilir.
  area: string;
  lat: number;
  lng: number;
}

export function fixMojibake(text: string): string {
  // Bazı açıklamalar UTF-8 iken Latin-1 sanılıp tekrar kodlanmış ("Transportationâ\u0080\u0099s").
  if (!/[\u0080-\u009f]/.test(text)) return text;
  const repaired = Buffer.from(text, 'latin1').toString('utf8');
  return repaired.includes('�') ? text : repaired;
}

// Kaynak saatler New York yerel saatidir ve saat dilimi içermez. Duvar saati İstanbul saati (UTC+3,
// yaz saati yok) olarak okunur: gün içi dağılım korunur ve sonuç hiçbir zaman gerçek andan ileride olmaz.
export function parseLocalTime(value: string | undefined): Date | null {
  const match = value?.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/);
  if (!match) return null;
  const date = new Date(`${match[1]}+03:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function priorityFor(complaintType: string, descriptor: string | undefined): WorkOrderPriority {
  if (descriptor && URGENT_DESCRIPTOR.test(descriptor.trim())) return WorkOrderPriority.URGENT;
  return COMPLAINT_TYPES[complaintType]?.priority ?? WorkOrderPriority.MEDIUM;
}

export function cancellationFor(resolution: string | undefined) {
  if (!resolution) return null;
  return CANCELLATION_RULES.find(({ pattern }) => pattern.test(resolution)) ?? null;
}

function finalStatus(record: Nyc311Record): WorkOrderStatus | null {
  switch (record.status) {
    case 'Open':
    case 'Unspecified':
      return WorkOrderStatus.OPEN;
    case 'Assigned':
    case 'Pending':
      return WorkOrderStatus.ASSIGNED;
    case 'In Progress':
    case 'Started':
      return WorkOrderStatus.IN_PROGRESS;
    case 'Closed':
      return cancellationFor(record.resolution_description) ? WorkOrderStatus.CANCELLED : WorkOrderStatus.COMPLETED;
    default:
      return null;
  }
}

// Kaynak yalnızca açılış ve kapanış (veya son işlem) anını verir. Ara durumların anları bu aralığa
// sabit oranlarla yerleştirilir; durum makinesindeki geçiş sırası (bkz. work-order-transitions) korunur.
function statusPath(status: WorkOrderStatus, duplicate: boolean): WorkOrderStatus[] {
  switch (status) {
    case WorkOrderStatus.OPEN:
      return [];
    case WorkOrderStatus.ASSIGNED:
      return [WorkOrderStatus.ASSIGNED];
    case WorkOrderStatus.IN_PROGRESS:
      return [WorkOrderStatus.ASSIGNED, WorkOrderStatus.IN_PROGRESS];
    case WorkOrderStatus.COMPLETED:
      return [WorkOrderStatus.ASSIGNED, WorkOrderStatus.IN_PROGRESS, WorkOrderStatus.COMPLETED];
    case WorkOrderStatus.CANCELLED:
      // IN_PROGRESS → CANCELLED yalnızca yöneticiye açık; iptaller atanmış durumdan yapılır.
      return duplicate ? [WorkOrderStatus.CANCELLED] : [WorkOrderStatus.ASSIGNED, WorkOrderStatus.CANCELLED];
  }
}

const INTERMEDIATE_FRACTION: Partial<Record<WorkOrderStatus, number>> = {
  [WorkOrderStatus.ASSIGNED]: 0.2,
  [WorkOrderStatus.IN_PROGRESS]: 0.5,
};

function describe(record: Nyc311Record): string {
  const place = [record.incident_address, record.borough].filter(Boolean).join(', ');
  return [
    `Kaynak: NYC 311 #${record.unique_key} (NYC Open Data)`,
    `Şikâyet: ${[record.complaint_type, record.descriptor].filter(Boolean).join(' / ')}`,
    place && `Özgün adres: ${place}`,
    record.resolution_description && `Sonuç: ${fixMojibake(record.resolution_description)}`,
    'Not: Konum, İstanbul’daki bir demo ilçesine ölçeklenerek taşındı.',
  ].filter(Boolean).join('\n');
}

// Kayıt iş emrine çevrilemiyorsa (bilinmeyen tür/durum, bozuk tarih, kapanışı açılıştan önce) null döner.
export function buildPlan(record: Nyc311Record, now: Date): WorkOrderPlan | null {
  const type = COMPLAINT_TYPES[record.complaint_type];
  const status = finalStatus(record);
  const createdAt = parseLocalTime(record.created_date);
  if (!type || !status || !record.unique_key || !createdAt || createdAt > now) return null;

  const cancellation = status === WorkOrderStatus.CANCELLED ? cancellationFor(record.resolution_description) : null;
  const path = statusPath(status, cancellation?.duplicate ?? false);

  let end = createdAt;
  if (status === WorkOrderStatus.COMPLETED || status === WorkOrderStatus.CANCELLED) {
    const closedAt = parseLocalTime(record.closed_date) ?? parseLocalTime(record.resolution_action_updated_date);
    if (!closedAt || closedAt < createdAt || closedAt > now) return null;
    end = closedAt;
  } else if (path.length > 0) {
    const updatedAt = parseLocalTime(record.resolution_action_updated_date);
    if (updatedAt && updatedAt > createdAt && updatedAt <= now) end = updatedAt;
  }

  const history: StatusStep[] = [
    { fromStatus: null, toStatus: WorkOrderStatus.OPEN, changedAt: createdAt, reason: null, withTeam: false },
  ];
  const span = end.getTime() - createdAt.getTime();
  path.forEach((toStatus, index) => {
    const isLast = index === path.length - 1;
    const planned = isLast ? end.getTime() : createdAt.getTime() + span * (INTERMEDIATE_FRACTION[toStatus] ?? 0.5);
    const previous = history[history.length - 1];
    // Aynı ana düşen adımlar sıralı kalsın diye her adım bir öncekinden en az bir saniye sonradır.
    const changedAt = new Date(Math.max(planned, previous.changedAt.getTime() + 1000));
    history.push({
      fromStatus: previous.toStatus,
      toStatus,
      changedAt,
      reason: toStatus === WorkOrderStatus.CANCELLED ? cancellation!.reason : null,
      withTeam: path[0] === WorkOrderStatus.ASSIGNED,
    });
  });

  const priority = priorityFor(record.complaint_type, record.descriptor);
  return {
    externalId: record.unique_key,
    label: type.label,
    description: describe(record),
    priority,
    status,
    assigned: path[0] === WorkOrderStatus.ASSIGNED,
    createdAt,
    updatedAt: history[history.length - 1].changedAt,
    dueAt: new Date(createdAt.getTime() + SLA_HOURS[priority] * HOUR_MS),
    history,
  };
}

const METERS_PER_DEGREE_LAT = 110_574;
const METERS_PER_DEGREE_LNG_AT_EQUATOR = 111_320;

function coordinates(record: Nyc311Record): { lat: number; lng: number } | null {
  const lat = Number(record.latitude);
  const lng = Number(record.longitude);
  if (!record.latitude || !record.longitude || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

function boardKey(record: Nyc311Record): string {
  return record.community_board || record.borough || 'Unspecified';
}

// Her NYC mahalle kurulu (community board) bir İstanbul ilçesine eşlenir. Noktanın kurul merkezine göre
// konumu, kurulun %95 yarıçapı `radiusMeters` olacak şekilde ölçeklenip ilçe merkezinin çevresine taşınır.
// Böylece kümelenme ve yoğunluk farkları korunur; hiçbir nokta ilçe merkezinden `maxMeters` uzağa düşmez.
export function createLocationMapper(
  records: readonly Nyc311Record[],
  districts: readonly District[],
  { radiusMeters = 2_400, maxMeters = 2_850 } = {},
): (record: Nyc311Record) => MappedLocation | null {
  const groups = new Map<string, { lat: number; lng: number }[]>();
  for (const record of records) {
    const point = coordinates(record);
    if (!point) continue;
    const key = boardKey(record);
    const group = groups.get(key);
    if (group) group.push(point);
    else groups.set(key, [point]);
  }

  const boards = new Map<string, { lat: number; lng: number; scale: number; district: District }>();
  [...groups.keys()].sort().forEach((key, index) => {
    const points = groups.get(key)!;
    const lat = points.reduce((sum, p) => sum + p.lat, 0) / points.length;
    const lng = points.reduce((sum, p) => sum + p.lng, 0) / points.length;
    const lngMeters = METERS_PER_DEGREE_LNG_AT_EQUATOR * Math.cos((lat * Math.PI) / 180);
    const distances = points
      .map((p) => Math.hypot((p.lng - lng) * lngMeters, (p.lat - lat) * METERS_PER_DEGREE_LAT))
      .sort((a, b) => a - b);
    const radius = Math.max(distances[Math.floor(0.95 * (distances.length - 1))], 200);
    boards.set(key, { lat, lng, scale: radiusMeters / radius, district: districts[index % districts.length] });
  });

  return (record) => {
    const point = coordinates(record);
    const area = boardKey(record);
    const board = boards.get(area);
    if (!point || !board) return null;
    const sourceLngMeters = METERS_PER_DEGREE_LNG_AT_EQUATOR * Math.cos((board.lat * Math.PI) / 180);
    let dx = (point.lng - board.lng) * sourceLngMeters * board.scale;
    let dy = (point.lat - board.lat) * METERS_PER_DEGREE_LAT * board.scale;
    const distance = Math.hypot(dx, dy);
    if (distance > maxMeters) {
      dx *= maxMeters / distance;
      dy *= maxMeters / distance;
    }
    const { district } = board;
    const targetLngMeters = METERS_PER_DEGREE_LNG_AT_EQUATOR * Math.cos((district.lat * Math.PI) / 180);
    return { district, area, lat: district.lat + dy / METERS_PER_DEGREE_LAT, lng: district.lng + dx / targetLngMeters };
  };
}

export interface TeamCapacity {
  id: number;
  // Aktif üye sayısı; ekibin alacağı iş payı bununla orantılıdır.
  members: number;
}

// Kümeleri (mahalle kurullarını) ekiplere, her ekibin iş sayısı aktif üye sayısıyla orantılı olacak şekilde
// dağıtır. Bir küme bölünmez. En büyük küme önce yerleşir ve her küme, aldıktan sonra kişi başına yükü en
// düşük kalacak ekibe gider. `initialLoads` ekiplerin hâlihazırdaki iş sayısıdır (ör. önceki aktarımlar).
export function assignAreasToTeams(
  areaLoads: ReadonlyMap<string, number>,
  teams: readonly TeamCapacity[],
  initialLoads: ReadonlyMap<number, number> = new Map(),
): Map<string, number> {
  const candidates = teams.filter(({ members }) => members > 0).sort((a, b) => a.id - b.id);
  if (candidates.length === 0) throw new Error('At least one team with an active member is required.');

  const loads = new Map(candidates.map(({ id }) => [id, initialLoads.get(id) ?? 0]));
  const result = new Map<string, number>();
  const areas = [...areaLoads].sort(([keyA, loadA], [keyB, loadB]) => loadB - loadA || keyA.localeCompare(keyB));
  for (const [area, load] of areas) {
    let best = candidates[0];
    for (const team of candidates.slice(1)) {
      if ((loads.get(team.id)! + load) / team.members < (loads.get(best.id)! + load) / best.members) best = team;
    }
    loads.set(best.id, loads.get(best.id)! + load);
    result.set(area, best.id);
  }
  return result;
}

// Tohumlu karıştırma: aynı veri ve aynı --seed her çalıştırmada aynı örneği seçer.
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
