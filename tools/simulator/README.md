# Personel konum simülatörü

Simülatör, konumu olan açık iş emirleri arasında 30 km/sa ile ilerleyen personeli taklit eder. İlk konumu hemen gönderir. Varsayılan olarak 20 personeli simüle eder ve her 10 saniyede bir yeni konum gönderir. Bir hedefe ulaşan personel 30 saniye bekler ve bu sırada da konum göndermeyi sürdürür.

## Başlatma

Node.js 24 ve pnpm gerekir. Yerel API’de aktif personel ve konumu olan en az iki açık iş emri bulunmalı.

```sh
cd tools/simulator
pnpm install --frozen-lockfile
cp .env.example .env
```

`.env` içine yerel Mini WFM admin hesabının kullanıcı adı ve şifresini yaz. Varsayılan API adresi `http://localhost:3000/api`.

```sh
pnpm simulate --count 3 --interval 10
pnpm test
```

`--interval` saniye cinsindendir. `Ctrl+C` ile durdurabilirsin. API geçici olarak kapanırsa betik sonraki turlarda tekrar dener.

## Kontrol

DBeaver’da `workforce.workforce_user_location` tablosunu sorgula. Seçilen her personel için tek satır olmalı. `location` ve `recorded_at` değerlerini birkaç tur boyunca karşılaştır. Personel hedefte beklerken koordinat aynı kalır ve `recorded_at` yenilenir.

Swagger’daki `GET /api/live/locations` ile güncel konumları görebilirsin. Simülatör durduktan sonra, son ölçümün üzerinden beş dakika geçen personel canlı listeden düşer.
