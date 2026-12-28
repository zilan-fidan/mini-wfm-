export interface District {
  name: string;
  lat: number;
  lng: number;
}

// Demo iş emirlerinin yerleştirildiği ilçe merkezleri (seed:demo ve seed:nyc311 ortak kullanır).
export const DISTRICTS: readonly District[] = [
  { name: 'Beşiktaş', lat: 41.043, lng: 29.009 },
  { name: 'Kadıköy', lat: 40.991, lng: 29.024 },
  { name: 'Üsküdar', lat: 41.026, lng: 29.015 },
  { name: 'Şişli', lat: 41.061, lng: 28.988 },
  { name: 'Fatih', lat: 41.02, lng: 28.95 },
  { name: 'Bakırköy', lat: 40.98, lng: 28.872 },
  { name: 'Sarıyer', lat: 41.167, lng: 29.057 },
  { name: 'Ataşehir', lat: 40.982, lng: 29.12 },
  { name: 'Maltepe', lat: 40.925, lng: 29.132 },
  { name: 'Kartal', lat: 40.889, lng: 29.188 },
];
