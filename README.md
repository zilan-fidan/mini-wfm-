# Mini WFM

Mini WFM, ekiplerin ve personellerin yönetildiği başlangıç seviyesinde bir Workforce Management projesidir. Tek bir Git reposunda beş uygulama ve bir geliştirme aracı bulunur:

| Uygulama | Teknoloji | Görevi |
|---|---|---|
| `web` | React 19, Vite, Ant Design 5, TanStack Query | Tarayıcı arayüzü |
| `api` | NestJS (HTTP) | Dış dünyaya açık REST API, doğrulama, Swagger |
| `workforce-service` | NestJS (TCP microservice), TypeORM | İş kuralları ve veritabanı; iş emri olaylarını RabbitMQ'ya yayınlar |
| `notification-service` | NestJS (RabbitMQ + TCP microservice), TypeORM | Olaylardan bildirim üretir ve bildirimleri listeler |
| `graph-service` | NestJS (RabbitMQ + TCP microservice), Neo4j | Envanterin graf kopyasını tutar; BOM, etki ve malzeme kaynağı sorgularını yanıtlar |
| `tools/simulator` | Node.js | Geliştirme aracı: saha personelinin konumunu api'ye gönderen simülatör |

Docker içinde PostgreSQL (PostGIS), RabbitMQ, Redis ve Neo4j kullanılır.

## Mimari

```text
Tarayıcı (yerelde Vite: 5173 · Docker'da nginx: 8080)
   │  /api/* istekleri Vite proxy'si veya nginx ile 3000'e gider
   ▼
  api (HTTP 3000) ── TCP (4001) ──►  workforce-service ──────────►  PostgreSQL (5433)
  doğrulama, Swagger │               iş kuralları, TypeORM   │         workforce şeması
                     │                       │ emit          │         notification şeması
                     │                       ▼               │
                     │               RabbitMQ (5672)         │
                     │               kuyruk: notification_events
                     │                       │ consume (manuel ack)
                     │                       ▼               │
                     └── TCP (4002) ──► notification-service ┘
                         (bildirim okuma)

  Envanter grafı:
  PostgreSQL tetikleyicileri ──► inventory_graph_outbox ──► RabbitMQ (inventory-graph) ──► graph-service ──► Neo4j (7687)
  api ── TCP (4003) ──► graph-service   (BOM, etki ve malzeme kaynağı sorguları)
```

- **web** API'ye doğrudan değil `/api` önekiyle istek atar; Vite geliştirme sunucusu bu istekleri `http://localhost:3000` adresine iletir.
- **api** işi kendisi yapmaz. Gelen isteği doğrular (`ValidationPipe`) ve `workforce-service`'e TCP mesajı olarak gönderir. Servisten gelen hata kodunu ve mesajını aynen HTTP cevabına çevirir.
- **workforce-service** HTTP dinlemez; yalnızca TCP mesajlarını (`@MessagePattern`) işler. Açılışta veritabanı migration'larını otomatik çalıştırır.
- **graph-service** envanter tablolarındaki değişiklikleri PostgreSQL tetikleyicilerinin yazdığı olaylardan alır ve Neo4j'deki kopyayı günceller. Kopya bozulursa PostgreSQL'den baştan kurulabilir (bkz. [Envanter grafı](#envanter-grafı)).
- TCP servislerinde (4001, 4002, 4003) kimlik doğrulaması yoktur; yerelde yalnızca `127.0.0.1` dinlerler (bkz. [Güvenlik ve işletim notları](#güvenlik-ve-işletim-notları)).

## Gereksinimler

| Araç | Sürüm | Not |
|---|---|---|
| Node.js | 24 LTS | `node -v` ile kontrol edin |
| pnpm | 12 ile denendi | `npm install -g pnpm` |
| Docker Desktop | güncel | PostgreSQL container'ı için; çalışır durumda olmalı |
| Git | güncel | |

## Kurulum

### 1. Repoyu klonlayın

```bash
git clone https://github.com/zilan-fidan/mini-wfm-.git mini-wfm
cd mini-wfm
```

### 2. Ortam değişkenlerini hazırlayın

Parolalar repoda tutulmaz. Her kurulum kendi parolalarını git dışındaki `.env` dosyalarına yazar (`.gitignore` tüm `.env` dosyalarını dışlar, yalnızca `.env.example` dosyaları repodadır).

**a) Docker Compose parolaları (kök `.env`).** Compose bu dosyayı otomatik okur; bir değer eksikse hiçbir servisi açmadan hata verir.

```bash
cp .env.example .env
openssl rand -hex 24   # her parola için ayrı çalıştırın; çıktıyı .env'deki ilgili satıra yazın
```

| Değişken | Açıklama |
|---|---|
| `POSTGRES_PASSWORD` | PostgreSQL `postgres` kullanıcısının parolası |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD` | RabbitMQ kullanıcısı (örnekte `wfm`) ve parolası |
| `NEO4J_PASSWORD` | Neo4j `neo4j` kullanıcısının parolası, en az 8 karakter |

Yalnızca harf ve rakam kullanın: RabbitMQ parolası `amqp://` adresinin içine yazılır. Bu parolalar **yalnızca volume ilk oluşturulurken** okunur; sonradan `.env`'de değiştirmek veritabanındaki parolayı değiştirmez (bkz. [Parolaları değiştirme](#parolaları-değiştirme)).

**b) Servis ayarları.** Her uygulama kendi klasöründeki `.env` dosyasını okur:

```bash
cp api/.env.example api/.env
cp workforce-service/.env.example workforce-service/.env
cp notification-service/.env.example notification-service/.env
cp graph-service/.env.example graph-service/.env
```

Kopyaladıktan sonra boş bırakılan değerleri doldurun:

| Dosya | Değişken | Değer |
|---|---|---|
| `api/.env` | `JWT_SECRET` | `openssl rand -hex 32` çıktısı |
| `workforce-service/.env` | `DB_PASSWORD` | kök `.env`'deki `POSTGRES_PASSWORD` |
| `workforce-service/.env` | `RABBITMQ_URL` | `amqp://<RABBITMQ_USER>:<RABBITMQ_PASSWORD>@localhost:5672` |
| `workforce-service/.env` | `INITIAL_ADMIN_PASSWORD` | ilk ADMIN hesabının parolası (en az 8 karakter; yalnızca ilk kurulumda okunur) |
| `notification-service/.env` | `DB_PASSWORD`, `RABBITMQ_URL` | workforce-service ile aynı |
| `graph-service/.env` | `NEO4J_PASSWORD` | kök `.env`'deki `NEO4J_PASSWORD` |
| `graph-service/.env` | `RABBITMQ_URL` | workforce-service ile aynı |

Docker Compose ile çalışırken container'lar parolaları kök `.env`'den alır; servis `.env` dosyalarındaki parolalar yalnızca yerelde `pnpm start:dev` ile çalışırken kullanılır. İkisi aynı olmalıdır. `web` için `.env` dosyası gerekmez. Değişkenlerin anlamı için [Ayarlar](#ayarlar) bölümüne bakın.

### 3. Veritabanını başlatın

Proje kök dizininde:

```bash
docker compose up -d
docker ps   # "mini-wfm-postgres" container'ı listelenmeli
```

### 4. Bağımlılıkları kurun

Her uygulamanın kendi `package.json` dosyası vardır; üçünde ayrı ayrı kurulum yapılır:

```bash
cd workforce-service && pnpm install && cd ..
cd notification-service && pnpm install && cd ..
cd api && pnpm install && cd ..
cd web && pnpm install && cd ..
```

## Tüm backend'i Docker ile çalıştırma

PostgreSQL, RabbitMQ, `workforce-service`, `notification-service` ve `api` tek komutla açılır (önce [2. adımdaki](#2-ortam-değişkenlerini-hazırlayın) `.env` dosyaları hazır olmalı):

```bash
docker compose --profile app up -d --build
```

- Açılış sırası healthcheck'lerle sağlanır: PostgreSQL ve RabbitMQ `healthy` olmadan `workforce-service` başlamaz; `workforce-service` migration'larını bitirip TCP portunu açınca `notification-service`, ikisi hazır olunca `api` başlar.
- Migration'lar servisler açılırken otomatik çalışır; ilk admin hesabı `workforce-service/.env` içindeki `INITIAL_ADMIN_*` değerleriyle oluşturulur.
- Web: http://localhost:8080 · Swagger: http://localhost:3000/docs
- Bilgisayara yayımlanan portlar (8080, 3000, 5433, 5672, 15672, 6379, 7474, 7687) yalnızca `127.0.0.1`'e bağlıdır; aynı ağdaki başka cihazlar erişemez. Container'lar arası iletişim bundan etkilenmez.
- Container'lar birbirine servis adıyla ulaşır (`postgres:5432`, `rabbitmq:5672`, `workforce-service:4001`, `notification-service:4002`). `.env` dosyaları container'a çalışma zamanında verilir; `docker-compose.yaml` içindeki `environment` bölümü buradaki `localhost` adreslerini container adresleriyle ezer. `.env` imaja kopyalanmaz.
- İmajlar multi-stage build ile üretilir: son imajda yalnız derlenmiş `dist/` ve üretim bağımlılıkları bulunur, uygulama root olmayan `node` kullanıcısıyla çalışır. Web imajı Vite çıktısını Nginx ile sunar ve `/api/` isteklerini Compose ağındaki API’ye iletir.

```bash
docker compose --profile app ps          # durum ve health bilgisi
docker compose --profile app logs -f api # logları izler
docker compose --profile app down        # tümünü kapatır, veriler korunur
```

Yerel geliştirmede yalnız altyapıyı (PostgreSQL, RabbitMQ ve Redis) açmak için `docker compose up -d` yeterlidir; `app` profilindeki servisler bu komutla açılmaz. Uygulama container'ları çalışırken yerelde `pnpm start:dev` açarsanız portlar (3000) çakışır; önce `docker compose --profile app stop api workforce-service notification-service` ile durdurun.

## Çalıştırma

**Sıra önemlidir:** `docker compose up -d` (PostgreSQL + RabbitMQ + Redis) → `workforce-service` → `notification-service` → `api` → `web`. Her biri için ayrı bir terminal açın.

```bash
# Terminal 1: iş kuralları servisi (açılışta migration'ları çalıştırır)
cd workforce-service
pnpm start:dev

# Terminal 1b: bildirim servisi (açılışta kendi migration'larını çalıştırır; RabbitMQ açık olmalı)
cd notification-service
pnpm start:dev

# Terminal 2: HTTP API
cd api
pnpm start:dev

# Terminal 3: arayüz
cd web
pnpm dev
```

`start:dev` izleme modunda çalışır: kod değişince servis kendiliğinden yeniden başlar.

Her şeyin ayakta olduğunu kontrol etmek için:

1. `http://localhost:3000/api/health` adresi `{"workforce":"pong","redis":"up"}` döndürmeli. Bu, `api` ile `workforce-service` arasındaki bağlantıyı doğrular.
2. `http://localhost:5173` adresinde arayüz açılmalı ve sol menüde **Ekipler** ile **Personeller** görünmeli.
3. API'yi elle denemek için Swagger: `http://localhost:3000/docs`.

## Portlar

| Port | Uygulama | Protokol | Adres / not |
|---|---|---|---|
| `8080` | Docker web | HTTP | `http://localhost:8080` · yalnızca `127.0.0.1` |
| `5173` | Vite geliştirme sunucusu | HTTP | `http://localhost:5173` |
| `3000` | api | HTTP | API: `http://localhost:3000/api` · Swagger: `http://localhost:3000/docs` · Docker'da yalnızca `127.0.0.1` |
| `4001` | workforce-service | TCP | Tarayıcıdan açılmaz; sadece `api` bağlanır |
| `4002` | notification-service | TCP | Bildirim okuma; sadece `api` bağlanır. HTTP portu yoktur |
| `4003` | graph-service | TCP | Graf sorguları; sadece `api` bağlanır |
| `5672` | RabbitMQ | AMQP | workforce-service yayınlar, notification-service tüketir · yalnızca `127.0.0.1` |
| `15672` | RabbitMQ yönetim arayüzü | HTTP | `http://localhost:15672` · kök `.env`'deki `RABBITMQ_USER` / `RABBITMQ_PASSWORD` · yalnızca `127.0.0.1` |
| `5433` | PostgreSQL | TCP | Container içinde `5432`, bilgisayarda `5433` · yalnızca `127.0.0.1` |
| `6379` | Redis | TCP | Bilgisayardan `127.0.0.1:6379`, Compose ağında `redis:6379` |
| `7474` | Neo4j Browser | HTTP | `http://localhost:7474` · kullanıcı `neo4j`, parola kök `.env`'deki `NEO4J_PASSWORD` |
| `7687` | Neo4j | Bolt | graph-service bağlanır; bilgisayardan `127.0.0.1:7687` |

PostgreSQL bağlantı bilgileri (DataGrip, DBeaver vb. için):

```text
Host: localhost (veya 127.0.0.1)   Port: 5433   Database: mini_wfm
Username: postgres   Password: kök .env'deki POSTGRES_PASSWORD
```

## Ayarlar

Ayarlar `@nestjs/config` ile okunur ve uygulama açılırken bir Joi şemasıyla doğrulanır (`src/config/env.validation.ts`). Zorunlu bir değer eksikse ya da sayı beklenen yere metin yazılmışsa uygulama **açılmaz** ve hatalı değişkenlerin hepsini tek seferde listeler:

```text
Error: Config validation error:
  - "PORT" must be a number
  - "DB_PASSWORD" is required
```

**api** (`api/.env`)

| Değişken | Zorunlu | Tip | Varsayılan | Açıklama |
|---|---|---|---|---|
| `NODE_ENV` | hayır | `development` / `production` / `test` | `development` | Çalışma ortamı |
| `PORT` | hayır | port numarası | `3000` | api'nin HTTP portu |
| `WORKFORCE_SERVICE_HOST` | **evet** | host adı | — | workforce-service adresi |
| `WORKFORCE_SERVICE_PORT` | **evet** | port numarası | — | workforce-service TCP portu |
| `NOTIFICATION_SERVICE_HOST` | **evet** | host adı | — | notification-service adresi |
| `NOTIFICATION_SERVICE_PORT` | **evet** | port numarası | — | notification-service TCP portu |
| `JWT_SECRET` | **evet** | en az 32 karakter | — | JWT imzalama anahtarı. Üretmek için: `openssl rand -hex 32` |
| `JWT_EXPIRES_IN` | hayır | `15m` / `30m` / `1h` / `2h` / `12h` / `1d` | `1h` | Token geçerlilik süresi |
| `REDIS_URL` | hayır | `redis://` / `rediss://` adresi | `redis://127.0.0.1:6379` | Önbellek (dashboard özeti, adres araması) |
| `GRAPH_SERVICE_HOST` | hayır | host adı | `localhost` | graph-service adresi |
| `GRAPH_SERVICE_PORT` | hayır | port numarası | `4003` | graph-service TCP portu |
| `RPC_TIMEOUT_MS` | hayır | 100–120000 | `10000` | workforce/notification çağrısının en uzun bekleme süresi; aşılırsa 503. Yalnızca beklemeyi keser, işlemi geri almaz |
| `TRUST_PROXY` | hayır | hop sayısı veya adres listesi | — (güvenilmez) | api bir ters vekil arkasındaysa istemci IP'si `X-Forwarded-For`'dan okunur; login deneme sınırı bu IP'yi sayar. Compose `loopback, uniquelocal` verir |

**workforce-service** (`workforce-service/.env`)

| Değişken | Zorunlu | Tip | Varsayılan | Açıklama |
|---|---|---|---|---|
| `NODE_ENV` | hayır | `development` / `production` / `test` | `development` | Çalışma ortamı |
| `PORT` | hayır | port numarası | `4001` | Dinlenen TCP portu; api'deki `WORKFORCE_SERVICE_PORT` ile aynı olmalı |
| `LISTEN_HOST` | hayır | adres veya makine adı | `127.0.0.1` | TCP dinleme adresi. Compose `0.0.0.0` verir; yerelde ağa açmayın (kimlik doğrulaması yok) |
| `DB_HOST` | **evet** | metin | — | PostgreSQL adresi |
| `DB_PORT` | hayır | port numarası | `5432` | PostgreSQL portu (Docker ile `5433`) |
| `DB_USERNAME` | **evet** | metin | — | |
| `DB_PASSWORD` | **evet** | metin | — | |
| `DB_DATABASE` | **evet** | metin | — | |
| `DB_LOGGING` | hayır | `all` / `false` / virgülle düzeyler | development: `all`, diğer: `error,warn,migration,schema` | SQL loglama. Üretimde sorgu metni ve parametreleri (kişisel veri içerebilir) loglanmaz |
| `DB_SLOW_QUERY_MS` | hayır | 0–600000 | `1000` | Bu süreyi aşan sorgular sorgu logları kapalıyken de yazılır; `0` = kapalı |
| `INITIAL_ADMIN_USERNAME`, `INITIAL_ADMIN_PASSWORD` | ilk kurulumda **evet** | metin; parola en az 8 karakter | — | Yalnızca ilk admin hesabını oluşturan migration okur |
| `RABBITMQ_URL` | **evet** | `amqp://` / `amqps://` adresi | — | ör. `amqp://<kullanıcı>:<parola>@localhost:5672`; değerler kök `.env`'deki `RABBITMQ_USER` / `RABBITMQ_PASSWORD` |
| `RABBITMQ_QUEUE` | hayır | metin | `notification_events` | notification-service ile aynı olmalı |
| `RABBITMQ_PUBLISH_TIMEOUT_MS` | hayır | 100–60000 | `3000` | Olay yayını bu süreyi aşarsa outbox üzerinden tekrar denenir |
| `OVERDUE_CHECK_CRON` | hayır | cron ifadesi | `*/15 * * * *` | Geciken iş emri kontrolünün aralığı. Geliştirmede `* * * * *` (her dakika). Geçersiz ifadede servis açılmaz |
| `REDIS_URL` | hayır | `redis://` / `rediss://` adresi | `redis://127.0.0.1:6379` | Dashboard özetinin yazıldığı Redis |
| `WORK_ORDER_ATTACHMENTS_DIR` | hayır | klasör yolu | `./uploads/work-order-attachments` | İş emri dosya eklerinin saklandığı yazılabilir klasör (Compose'da volume) |

**notification-service** (`notification-service/.env`)

| Değişken | Zorunlu | Tip | Varsayılan | Açıklama |
|---|---|---|---|---|
| `NODE_ENV` | hayır | `development` / `production` / `test` | `development` | Çalışma ortamı |
| `PORT` | hayır | port numarası | `4002` | TCP portu; api'deki `NOTIFICATION_SERVICE_PORT` ile aynı olmalı |
| `DB_HOST`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` | **evet** | metin | — | workforce-service ile aynı veritabanı, ayrı `notification` şeması |
| `DB_PORT` | hayır | port numarası | `5432` | Docker ile `5433` |
| `RABBITMQ_URL` | **evet** | `amqp://` / `amqps://` adresi | — | |
| `RABBITMQ_QUEUE` | hayır | metin | `notification_events` | workforce-service ile aynı olmalı |
| `RABBITMQ_PREFETCH` | hayır | 1–1000 | `10` | Ack'lenmemiş en fazla kaç mesaj aynı anda bu servise verilir |
| `LISTEN_HOST` | hayır | adres veya makine adı | `127.0.0.1` | TCP dinleme adresi. Compose `0.0.0.0` verir |

**graph-service** (ortam değişkenleri veya `graph-service/.env`; örnek: `graph-service/.env.example`. Ayarlar açılışta doğrulanır, parolaların varsayılanı yoktur)

| Değişken | Zorunlu | Tip | Varsayılan | Açıklama |
|---|---|---|---|---|
| `PORT` | hayır | port numarası | `4003` | TCP portu; api'deki `GRAPH_SERVICE_PORT` ile aynı olmalı |
| `LISTEN_HOST` | hayır | adres veya makine adı | `127.0.0.1` | TCP dinleme adresi. Compose `0.0.0.0` verir |
| `NEO4J_URI` | hayır | `bolt://` / `neo4j://` adresi | `bolt://127.0.0.1:7687` | |
| `NEO4J_USER` | hayır | metin | `neo4j` | |
| `NEO4J_PASSWORD` | **evet** | en az 8 karakter | — | Kök `.env`'deki `NEO4J_PASSWORD` ile aynı olmalı |
| `RABBITMQ_URL` | **evet** | `amqp://` / `amqps://` adresi | — | ör. `amqp://<kullanıcı>:<parola>@localhost:5672` |
| `GRAPH_RABBITMQ_QUEUE` | hayır | metin | `inventory-graph` | Graf olaylarının kuyruğu; geçersiz olaylar `<kuyruk>.dead-letter` kuyruğuna ayrılır |
| `WORKFORCE_SERVICE_HOST`, `WORKFORCE_SERVICE_PORT` | hayır | host / port | `127.0.0.1` / `4001` | Yalnızca rebuild komutu kullanır (PostgreSQL'den dışa aktarım) |

**Docker Compose** (kök `.env`; örnek: `.env.example`). Değer eksikse `docker compose` hiçbir servisi açmaz.

| Değişken | Zorunlu | Açıklama |
|---|---|---|
| `POSTGRES_PASSWORD` | **evet** | PostgreSQL `postgres` parolası; container'lara `DB_PASSWORD` olarak verilir |
| `RABBITMQ_USER`, `RABBITMQ_PASSWORD` | **evet** | RabbitMQ hesabı; container'lara `RABBITMQ_URL` içinde verilir |
| `NEO4J_PASSWORD` | **evet** | Neo4j parolası, en az 8 karakter |
| `GRAPH_RABBITMQ_QUEUE` | hayır | Varsayılan `inventory-graph` |

Yeni bir ayar eklerken üç yeri birlikte güncelleyin: şema (`env.validation.ts`), tip (`ApiEnv` / `WorkforceEnv` / `NotificationEnv`) ve `.env.example`.

## Testler

GitHub Actions her pull request'te ve `main` dalına yapılan push'larda
(`.github/workflows/ci.yml`) her uygulamayı ayrı bir işte çalıştırır. Bir işin
kırılması diğerlerini durdurmaz.

| Uygulama | CI adımları | Ne test ediliyor |
|---|---|---|
| `web` | lint, build, `pnpm test` | Kod kuralları, TypeScript tip kontrolü, yardımcı fonksiyonlar |
| `api` | lint, build, `pnpm test`, `pnpm test:e2e` | DTO doğrulamaları, guard'lar, controller'ın servise doğru mesajı göndermesi; e2e'de gerçek HTTP katmanı (login deneme sınırı, RPC süre sınırı dahil) |
| `workforce-service` | lint, build, migration, `pnpm test` | İş kuralları; `*.integration.spec.ts` dosyaları gerçek PostGIS veritabanında çalışır |
| `notification-service` | lint, build, `pnpm test` | Olay tüketimi, tekrar gelen olay, okundu işaretleme; entegrasyon testleri PostgreSQL ister |
| `graph-service` | build, `pnpm test` | Testcontainers ile gerçek PostGIS + RabbitMQ + Neo4j açar; outbox → kuyruk → graf akışını ve tetikleyici indekslerini doğrular |
| `tools/simulator` | `pnpm test` | Konum hareketi hesabı ve simülasyon akışı (vitest) |

Yerelde aynı kontrolleri çalıştırmak için:

```bash
docker compose up -d postgres        # entegrasyon testleri 127.0.0.1:5433'teki veritabanını kullanır
cd workforce-service && pnpm migration:run && pnpm lint && pnpm test && cd ..
cd notification-service && pnpm lint && pnpm test && cd ..
cd api && pnpm lint && pnpm test && pnpm test:e2e && cd ..
cd web && pnpm lint && pnpm build && pnpm test && cd ..
cd graph-service && pnpm build && pnpm test && cd ..   # Docker açık olmalı
cd tools/simulator && pnpm test && cd ..
```

Notlar:

- **Birim testleri** veritabanına bağlanmaz; servisler sahte nesnelerle değiştirilir.
- **Entegrasyon testleri** (`*.integration.spec.ts`) adres verilmezse CI'daki geçici
  PostgreSQL servisinin adresine (`127.0.0.1:5433/mini_wfm`, yalnızca CI'da geçerli test
  kimlik bilgileri) bağlanır. Yerelde geliştirme veritabanını kullanmamak için geçici bir
  container açıp `WORK_ORDERS_TEST_DATABASE_URL`, `SHIFTS_TEST_DATABASE_URL` gibi
  `*_TEST_DATABASE_URL` değişkenlerini verin. Testler kendi kayıtlarını oluşturup temizler.
- **graph-service testleri** Docker'ı kullanarak geçici konteynerler açar; ilk
  çalıştırmada imajların indirilmesi birkaç dakika sürebilir.

## Özellikler

### Ekipler

- Listeleme (arama, aktif/pasif filtresi, sayfalama), oluşturma, düzenleme, aktif/pasif yapma, silme.
- Ekip detay sayfasında **Üyeler** tablosu: Sicil No, Ad Soyad, Telefon ve onaylı **Çıkar** butonu.
- **Üye Ekle** butonu, personel aranıp seçilebilen bir modal açar. Başka ekipteki personeller ekip adıyla etiketlenir ve seçilemez. Pasif ekipte buton devre dışıdır; üzerine gelince nedeni görünür.

### Personeller

- Listeleme (ada göre arama, aktif/pasif filtresi, sayfalama), oluşturma, düzenleme, aktif/pasif yapma, silme.
- Listede ve detayda personelin **Ekip** bilgisi görünür.
- Form doğrulamaları backend ile aynıdır: ad/soyad zorunlu (en fazla 100 karakter), sicil no zorunlu ve benzersiz (en fazla 20 karakter), telefon opsiyonel (`5` ile başlayan 10 rakam).

### Ekip–personel ilişkisi

Her personel **en fazla bir** ekipte olabilir; bir ekibin birden çok personeli olabilir (`workforce_user.team_id` → `team.id`, ManyToOne).

| Endpoint | Açıklama |
|---|---|
| `GET /api/teams/:id` | Ekip detayı, üyeleriyle birlikte (`members`) |
| `POST /api/teams/:id/members` | Personeli ekibe ekler. Gövde: `{ "workforceUserId": 1 }` |
| `DELETE /api/teams/:id/members/:workforceUserId` | Personeli ekipten çıkarır |
| `GET /api/workforce-users`, `GET /api/workforce-users/:id` | Her kayıtta `team: { id, name }` ya da `null` |

İş kuralları:

| Durum | Cevap |
|---|---|
| Ekip veya personel yok | `404` |
| Ekibe eklerken ekip veya personel pasif | `409` |
| Personel zaten bir ekipte | `409`, mesajda hangi ekipte olduğu yazar |
| Çıkarılmak istenen personel o ekipte değil | `404` |
| Üyesi olan bir ekip silinmek isteniyor | `409` |
| Açık iş emri bulunan ekip pasife alınmak veya silinmek isteniyor | `409` |
| Yalnızca kapalı (geçmiş) iş emri bulunan ekip silinmek isteniyor | `409`; ekip pasife alınabilir |
| Açık iş emri bulunan ekibin son aktif personeli çıkarılmak, pasife alınmak veya silinmek isteniyor | `409` |
| Vardiyası veya (herhangi bir durumda) izin kaydı bulunan personel silinmek isteniyor | `409`; kayıtlar korunur, personel pasife alınabilir. Öncelik: vardiya → izin → son aktif üye |

Tüm hata cevapları `{ "statusCode": number, "message": string, "details"?: unknown }` biçimindedir ve arayüzde mesaj olarak gösterilir.

### Hesap yönetimi

Yöneticiler **Hesaplar** ekranından rolü ve aktifliği değiştirebilir, yeni parola belirleyebilir
ve açık oturumları kapatabilir. `PATCH /api/accounts/:id` isteğine bu alanlardan biri veya birkaçı
gönderilebilir (`role`, `isActive`, `password`, `revokeSessions`). Parola sıfırlamada en az 8 karakter
ve en fazla 72 UTF-8 bayt kabul edilir. Son aktif yöneticiyi pasifleştirme veya başka bir role geçirme
isteği `409` döner.

Hesap değişikliği veya açık oturumları kapatma işlemi oturum sürümünü artırır. API, korumalı
isteklerde JWT sürümünü güncel hesap kaydıyla karşılaştırır. Eski token bir sonraki istekte `401` alır.
Migration öncesinde oluşturulan tokenlar, sürümü henüz değişmemiş aktif hesaplarda geçerlilik süresi
boyunca kullanılabilir.

## Demo verisi

Yerel ortamda ekranları örnek kayıtlarla denemek için [demo veri setini ve senaryo rehberini](mocks/README.md) kullanın.

Haritayı, ana sayfayı ve listeleri daha fazla iş emriyle denemek için PostGIS'li
yerel veritabanında migration'ları uygulayın. En az bir aktif yönetici veya
planlayıcı hesabı ve bir aktif ekip gerekir.

```bash
cd workforce-service
pnpm migration:run
pnpm seed:demo
pnpm seed:demo --reset --count 500
```

`pnpm seed:demo` varsayılan olarak 2.000 yeni iş emri ekler. `--count` bu
sayıyı değiştirir. `--reset` önce bu komutun önceki çalıştırmalarında eklediği
iş emirlerini siler, ardından yeni kayıtları ekler. Elle girilen iş emirleri
ve `mocks/seed.sql` kayıtları korunur.

DBeaver'da toplam iş emri sayısını `workforce.work_order` tablosundan,
bu komutun ürettiği kayıt sayısını `workforce.demo_work_order` tablosundan
kontrol edebilirsiniz.

### Gerçek veriyle iş emirleri: NYC 311

Rastgele kayıtlar yerine gerçek dağılımlarla denemek için New York belediyesinin açık
[311 Service Requests](https://data.cityofnewyork.us/Social-Services/311-Service-Requests-from-2010-to-Present/erm2-nwe9)
veri setinden saha işine karşılık gelen talepler (sokak aydınlatması, trafik sinyali,
yol, kaldırım, su ve kanalizasyon, ağaç, trafik levhası) iş emri olarak aktarılabilir.
`seed:demo` ile aynı ön koşullar geçerlidir; atanmış iş emirleri için ekibin en az bir
aktif üyesi olmalıdır.

```bash
cd workforce-service
pnpm migration:run
pnpm seed:nyc311                                   # son 30 günden 2.000 iş emri
pnpm seed:nyc311 --days 60 --count 5000 --seed 7
pnpm seed:nyc311 --save nyc311.json                # indirilen veriyi dosyaya da yazar
pnpm seed:nyc311 --file nyc311.json --reset        # internet olmadan, aynı dosyadan yeniden yükler
```

| Seçenek | Varsayılan | Açıklama |
|---|---|---|
| `--count` | 2000 | Eklenecek iş emri sayısı |
| `--days` | 30 | İndirilecek dönem (gün). 30 gün yaklaşık 27.000 kayıt, 15 MB |
| `--seed` | 1 | Örneklemenin tohumu; aynı veri ve tohum aynı kayıtları seçer |
| `--file` / `--save` | | İndirmek yerine dosyadan oku / indirileni dosyaya yaz |
| `--reset` | | Önce bu komutun önceki aktarımlarını siler |
| `--notify-overdue` | | Aktarımda zaten gecikmiş işler için gecikme bildirimi üretilmesine izin verir |

Dönüşüm kuralları `src/seed/nyc311/nyc311.mapping.ts` içindedir:

- **Durum ve geçmiş:** Kaynağın `Open`, `Assigned`/`Pending`, `In Progress` ve `Closed`
  durumları iş emri durumlarına çevrilir. Kapanış açıklaması mükerrer kayıt, sorunun
  bulunamaması, müdahale gerekmemesi veya başka kuruma yönlendirme diyorsa iş emri
  gerekçesiyle **iptal**, değilse **tamamlandı** olur. Açılış ve kapanış anları gerçektir;
  kaynakta olmayan ara adımlar (atama, işe başlama) bu aralığa sabit oranlarla yerleştirilir
  ve durum makinesindeki geçiş sırasına uyar.
- **Saat:** Kaynaktaki New York duvar saati İstanbul saati olarak okunur. Gün içi yoğunluk
  korunur, hiçbir kayıt ileri tarihli olmaz.
- **Öncelik ve son tarih:** Kaynakta yoktur. Öncelik şikâyet türünden türetilir; ana boru
  patlaması, çökme, devrilen ağaç ve dur levhası gibi alt türler acildir. Son tarih
  öncelikten türetilir (acil 24 saat, yüksek 3 gün, orta 7 gün, düşük 14 gün).
- **Konum:** Her NYC mahalle kurulu bir demo ilçesine eşlenir. Noktalar kurul içindeki
  yerleşimleri korunarak ölçeklenir ve ilçe merkezinin 2,9 km çevresine taşınır. Özgün adres
  açıklamada kalır.
- **Ekip:** İşler, aktif üyesi olan aktif ekiplere **aktif üye sayısıyla orantılı** dağıtılır;
  kişi başına iş sayısı ekipler arasında yaklaşık eşit olur. Dağıtım birimi NYC mahalle
  kuruludur: bir kuruldan gelen işlerin hepsi aynı ekibe gider, böylece bir ekibin işleri
  haritada kümeler halinde görünür. Önceki aktarımlardan ekiplerde kalan işler de hesaba
  katılır. Ekip yapısı değiştiyse dağılımı güncellemek için `--reset` ile yeniden yükleyin.

Aktarılan kayıtlar `workforce.imported_work_order` tablosunda kaynaktaki numarasıyla
tutulur. Aynı talep ikinci kez eklenmez; `--reset` yalnızca bu kayıtları siler. Olay
(outbox) yayınlanmaz, yani aktarım bildirim üretmez. Verinin kullanım koşulları için
[NYC Open Data kullanım şartlarına](https://opendata.cityofnewyork.us/overview/#termsofuse)
bakın.

## Uçtan uca deneme

Arayüzden şu senaryo ile bütün akış denenebilir:

1. **Ekipler** → **Yeni Ekip** ile bir ekip oluşturun.
2. **Personeller** → **Yeni Personel** ile bir personel ekleyin.
3. Ekibin adına tıklayıp detayına girin → **Üye Ekle** → personeli seçin → **Ekle**. Personel **Üyeler** tablosunda, personel listesinde de **Ekip** kolonunda görünür.
4. **Ekipler** listesinde bu ekibi silmeyi deneyin. Ekip silinmez ve "Ekipte 1 personel var. Silmeden önce personelleri ekipten çıkarın" mesajı görünür.
5. Ekip detayında personelin satırındaki **Çıkar** butonuna basıp onaylayın.
6. Ekibi tekrar silin; bu sefer silinir.

## Veritabanı ve migration'lar

Tablolar `workforce` şemasında tutulur ve TypeORM migration'ları ile oluşturulur. `workforce-service` açılırken bekleyen migration'ları otomatik uygular (`migrationsRun: true`).

PostGIS'e geçmeden önce mevcut veritabanını yedekleyin. PostgreSQL ana sürümü 16 ve
`mini_wfm_postgres_data` volume'u aynı kalır.

```bash
docker compose exec -T postgres pg_dump -U postgres -Fc mini_wfm > mini_wfm-before-postgis.dump
docker compose up -d postgres
```

Sonraki `workforce-service` açılışında PostGIS ve konum migration'ları uygulanır.
Geri alırken önce konum migration'ını, ardından extension migration'ını geri alın.
Konum migration'ı koordinatları eski kolonlara taşır. `address` kolonu kaldırıldığı
için geçişten sonra girilen adresleri saklamak gerekiyorsa geri almadan önce ayrıca yedekleyin.

Entity değiştirildiğinde yeni migration üretmek ve yönetmek için (`workforce-service` klasöründe, veritabanı açıkken):

```bash
pnpm migration:generate src/migrations/MigrasyonAdi   # entity farkından migration üretir
pnpm migration:run                                    # bekleyen migration'ları uygular
pnpm migration:revert                                 # son migration'ı geri alır
```

Container yönetimi (proje kök dizininde):

```bash
docker compose down              # container'ı kaldırır, veriler korunur
docker compose logs -f postgres  # logları izler
```

> `docker compose down -v` volume'ü de siler; **tüm veriler kaybolur**.

## Proje yapısı

```text
mini-wfm/
├── docker-compose.yaml        # PostgreSQL + RabbitMQ + Redis; "app" profili: api + servisler
├── web/
│   └── src/
│       ├── api/               # HTTP istekleri (axios)
│       ├── components/        # form ve üye modalları, üyeler kartı
│       ├── pages/             # ekip/personel liste ve detay sayfaları
│       └── types/
├── api/
│   └── src/
│       ├── teams/             # /api/teams uç noktaları ve DTO'lar
│       ├── workforce-users/   # /api/workforce-users uç noktaları ve DTO'lar
│       ├── health/            # /api/health
│       └── common/filters/    # servis hatalarını HTTP cevabına çeviren filtre
├── workforce-service/
│   └── src/
│       ├── teams/             # ekip ve üyelik iş kuralları
│       ├── workforce-users/   # personel iş kuralları
│       ├── events/            # RabbitMQ olay sözleşmesi ve yayıncı
│       └── migrations/
└── notification-service/
    └── src/
        ├── common/events/     # olay sözleşmesi (workforce-service ile aynı)
        ├── notifications/     # olay tüketicisi (manuel ack), TCP okuma, bildirim kaydı
        └── migrations/        # notification şeması
```

## Güvenlik ve işletim notları

Uygulamaya dağılmış koruma ve işletim ayarlarının özeti. Değişkenlerin ayrıntısı
[Ayarlar](#ayarlar) tablolarındadır.

- **Login deneme sınırı.** `POST /api/auth/login` aynı IP'den dakikada 10 denemeye izin
  verir; fazlası `429` döner. api bir ters vekilin arkasındaysa `TRUST_PROXY` verilmezse
  tüm istekler vekilin IP'sinden geliyor görünür ve sınır herkesi birlikte sayar. Sayaç
  bellekte tutulur: api'nin birden fazla kopyası çalışırsa her kopya ayrı sayar.
- **Servis çağrılarında süre sınırı.** api, workforce ve notification servislerinin
  cevabını en fazla `RPC_TIMEOUT_MS` (varsayılan 10 sn) bekler, sonra `503` döner. Bu
  yalnızca beklemeyi keser; servis işlemi bitirmiş olabilir. Bu yüzden zaman aşımına
  uğrayan yazma isteğini tekrar göndermeden önce sonucu kontrol edin.
- **Güvenlik başlıkları.** api, helmet ile `X-Content-Type-Options`, `X-Frame-Options`,
  CSP gibi başlıkları ekler. HSTS ve `upgrade-insecure-requests` kapalıdır, çünkü TLS
  bu uygulamada değil, önündeki vekilde sonlanır; HTTPS'e geçildiğinde HSTS orada
  açılmalıdır.
- **TCP servisleri ağa açık değildir.** workforce (4001), notification (4002) ve
  graph (4003) servislerinde kimlik doğrulaması yoktur. Varsayılan `LISTEN_HOST`
  `127.0.0.1` olduğundan yerelde yalnızca aynı makineden erişilir. Docker Compose
  `0.0.0.0` verir, ama 4001–4003 portları bilgisayara yayımlanmaz; bu servislere
  yalnızca Compose ağındaki api ve diğer servisler ulaşır.
- **Bilgisayara yayımlanan portlar yalnızca `127.0.0.1`'e bağlıdır.** PostgreSQL (5433),
  RabbitMQ (5672, 15672), api (3000), web (8080), Redis ve Neo4j aynı ağdaki başka
  cihazlardan erişilemez. Başka bir cihazdan demo gerekiyorsa yalnızca web portunu
  geçici olarak açın, veritabanı ve RabbitMQ portlarını açmayın.
- **Parolalar repoda tutulmaz.** Compose parolaları kök `.env`'den, servisler kendi
  `.env` dosyalarından okur; hepsi `.gitignore` ile dışlanır ve imajlara kopyalanmaz
  (`.dockerignore`). Repoda yalnızca boş değerli `.env.example` dosyaları vardır. CI
  iş akışındaki parolalar yalnızca CI'ın geçici servis container'larına aittir.
- **SQL loglama.** workforce-service `NODE_ENV=development` dışında sorgu metinlerini
  loglamaz; yalnızca hata, uyarı, migration ve şema mesajları ile `DB_SLOW_QUERY_MS`'i
  aşan yavaş sorgular yazılır. Sorgu parametreleri kişisel veri içerebilir; üretimde
  `DB_LOGGING=all` yalnızca kısa süreli hata ayıklamada kullanılmalıdır.
- **Web önbelleği ve sayfa parçaları.** Her sayfa ayrı bir JS parçası olarak, ilk
  açıldığında yüklenir; harita kütüphanesi yalnızca harita sayfalarında iner. nginx,
  adı içerik özeti taşıyan `/assets/*` dosyalarını bir yıl (`immutable`), `index.html`'i
  ise `no-cache` ile sunar. Böylece yeni sürüm yayımlandığında tarayıcı yeni
  `index.html`'i hemen alır. Açık kalmış eski bir sekme artık bulunmayan bir parçayı
  isterse sayfa bir kez kendiliğinden yenilenir (`web/src/main.tsx`).

### Parolaları değiştirme

PostgreSQL, RabbitMQ ve Neo4j parolaları yalnızca volume ilk oluşturulurken okunur.
Volume oluştuktan sonra yalnızca `.env`'i değiştirmek yetmez: servisler yeni parolayla
bağlanmaya çalışır, veritabanı eskisini bekler. Parola değiştirirken şu adımları birlikte
uygulayın (veri silinmez):

1. Parolayı çalışan serviste değiştirin: PostgreSQL için `docker exec -it mini-wfm-postgres psql -U postgres -c "\password postgres"`,
   RabbitMQ için `docker exec -it mini-wfm-rabbitmq rabbitmqctl change_password <kullanıcı> '<yeni-parola>'`,
   Neo4j için Neo4j Browser'da `ALTER CURRENT USER SET PASSWORD FROM '<eski>' TO '<yeni>'` (system veritabanında).
2. Aynı değeri kök `.env` ile servislerin `.env` dosyalarına (`DB_PASSWORD`, `RABBITMQ_URL`, `NEO4J_PASSWORD`) yazın.
3. Uygulama container'larını yeniden başlatın: `docker compose --profile app up -d`.
4. DataGrip gibi araçlarda kayıtlı parolayı güncelleyin.

Volume'leri silen `docker compose down -v` komutunu kullanmayın; tüm veriler silinir.

## Sık karşılaşılan hatalar

| Belirti | Olası neden ve çözüm |
|---|---|
| `docker compose`: `required variable POSTGRES_PASSWORD is missing a value` | Kök `.env` yok veya değer boş. `cp .env.example .env` ile oluşturup doldurun ([Kurulum](#2-ortam-değişkenlerini-hazırlayın)). |
| Servis açılırken `password authentication failed` / RabbitMQ `ACCESS_REFUSED` | `.env`'deki parola volume oluşturulurken kullanılan parolayla aynı değil. [Parolaları değiştirme](#parolaları-değiştirme) bölümüne bakın. |
| Arayüzde "Sunucuya ulaşılamıyor" | `api` çalışmıyor. Terminal 2'de `pnpm start:dev` çalıştırın. |
| API `503 Servise şu anda ulaşılamıyor` dönüyor | `workforce-service` çalışmıyor veya 4001 portunda değil. |
| Açılışta `Config validation error` | `.env` dosyası yok ya da listelenen değişkenler eksik/hatalı. `.env.example` ile karşılaştırın. |
| `workforce-service` açılmıyor, veritabanı bağlantı hatası | Docker Desktop kapalı ya da container ayakta değil (`docker compose up -d`). |
| `port is already allocated` (5433) | Bilgisayarda başka bir PostgreSQL bu portu kullanıyor; onu durdurun ya da `docker-compose.yaml` ve `.env` içindeki portu değiştirin. |
| Backend değişikliğinden sonra yeni alanlar gelmiyor veya sayfa beyaz kalıyor | Servis izleme modu olmadan (`pnpm start`) başlatılmış ve eski kodla çalışıyor. Durdurup `pnpm start:dev` ile yeniden başlatın. |
| Başarı/hata mesajları ve onay pencereleri görünmüyor | `web/src/main.tsx` dosyasının en üstündeki `@ant-design/v5-patch-for-react-19` import'u silinmiş olabilir. Ant Design 5'in bu bileşenleri React 19'da bu yama olmadan çalışmaz. |


### Takvim vardiya listesi

`GET /api/shifts?from=2026-11-12T00:00:00%2B03:00&to=2026-11-14T00:00:00%2B03:00`

ADMIN, PLANNER ve VIEWER rolleri listeyi okuyabilir. `from` ve `to` zorunlu ISO 8601 tarihleridir;
`from < to` olmalı ve aralık en fazla 31 × 24 saat olmalıdır (aksi halde 400).
Saat dilimini açıkça belirtin; URL içindeki `+` işaretini `%2B` olarak kodlayın.
İsteğe bağlı pozitif `workforceUserId` ve `teamId` filtreleri birlikte kullanılabilir.
Liste sayfalı değildir, `startAt` artan sıradadır. Her vardiyanın `workforceUser`
alanında `id`, `firstname`, `lastname` ve `team: { id, name }` bulunur; ekipsiz personelde `team: null` döner.
Personel ve ekip tek SQL sorgusunda join ile yüklenir.

Aralık `[from, to)` şeklindedir: `startAt < to AND endAt > from`.
Örneğin 12 Kasım 23:00–13 Kasım 07:00 vardiyası iki günün ayrı sorgusunda da görünür.
Tam `from` anında biten veya tam `to` anında başlayan vardiyalar dahil edilmez.

**Ekip filtresi sınırlaması:** `teamId` personelin şu anki ekibine göre çalışır.
Personel başka ekibe taşındığında geçmiş vardiyalar da yeni ekibinin altında listelenir;
vardiyanın oluşturulduğu tarihteki ekip bilgisi saklanmaz.

Doğrulama:

- API query testleri: `cd api && npm test -- --runInBand src/shifts/shifts-list.spec.ts`
- PostgreSQL entegrasyonu: `cd workforce-service && npm test -- --runInBand src/shifts/shifts-list.integration.spec.ts`

Entegrasyon testi varsayılan olarak Docker Compose veritabanına (`127.0.0.1:5433/mini_wfm`)
bağlanır; farklı test veritabanı için `SHIFTS_TEST_DATABASE_URL` kullanılır.
Test kendi benzersiz şemasını oluşturup sonunda kaldırır; bağlantı kullanıcısının şema oluşturma yetkisi gerekir.


### Ekibin aktif üyelerine toplu vardiya

`POST /api/teams/:id/shifts` (ADMIN, PLANNER)

```json
{
  "startAt": "2099-01-01T08:00:00+03:00",
  "endAt": "2099-01-01T16:00:00+03:00",
  "note": "Ekip vardiyası"
}
```

Mevcut vardiya kuralları geçerlidir: tarihler saat dilimi içermeli, başlangıç geçmişte olmamalı,
süre 1–12 saat olmalıdır. Başarıda 201 ile oluşturulan vardiyaların listesi döner.
`createdById` doğrulanmış actor bağlamından alınır; gövdeden kabul edilmez.
Ekip yoksa 404; ekip pasifse veya aktif üyesi yoksa 409 döner. Pasif üyeler işleme alınmaz.
Aktif üyelerden herhangi birinin vardiyası kesişiyorsa hiçbir yeni vardiya yazılmaz.
Çakışan tüm personeller birer kez listelenir:

```json
{
  "statusCode": 409,
  "message": "Bazı personellerin vardiyaları çakışıyor",
  "details": [
    { "workforceUserId": 1, "registrationNumber": "001", "firstname": "Ada", "lastname": "Yılmaz" },
    { "workforceUserId": 2, "registrationNumber": "002", "firstname": "Ali", "lastname": "Demir" }
  ]
}
```

`details` opsiyoneldir; verilmediğinde eski `{ statusCode, message }` yanıtı korunur.

**Transaction nasıl çalışır?** Ekip ve aktif üyeler okunur, tüm üyelerin çakışmaları tek sorguda
kontrol edilir ve kayıtlar aynı transaction manager üzerinden alınan repository ile yazılır.
Callback başarıyla biterse commit; hata fırlatırsa rollback olur. Ekip ve aktif üye satırlarına
alınan yazma kilitleri transaction bitene kadar tutulur; aynı ekibe eşzamanlı toplu istekler sıraya girer.
Tekil oluşturma, toplu oluşturma ve güncelleme yollarının tümü aynı personel satırlarında
`pessimistic_write` kilidi kullanır. Transaction'lar açıkça `READ COMMITTED` seviyesindedir:
kilidi bekleyen işlem, kilidi aldıktan sonra çakışma sorgusunda önceki işlemin commit ettiği vardiyayı görür.
Personel birden fazlaysa kilitler ID artan sırada alınır. Güncellemede önce vardiyanın güncel hali
kilitlenerek okunur, sonra eski/yeni personeller sıralı kilitlenir; çakışma kontrolü kendi vardiyasını dışlar.
Kontrol ve kayıt arasında transaction sona ermez. Controller kontrolleri ön kontroldür;
kesin kontroller transaction içindeki servis metodunda yeniden yapılır.
Güncellemede yalnızca gönderilen alanlar aktarılır; gönderilmeyenler kilitli güncel kayıttan korunur.
Bu garanti uygulamanın bu servis yolları içindir; doğrudan SQL yazan başka bir işlem de aynı
kilit protokolüne uymalıdır. Veritabanına tüm kaynaklardan yazmayı korumak için ayrıca bir
PostgreSQL exclusion constraint gerekir.

**Mentora anlatım:** Transaction olmadan üyeleri sırayla kaydetseydik ilk iki kayıt başarılı olup
üçüncüde hata oluştuğunda ilk iki kayıt veritabanında kalabilirdi. Önceden çakışma kontrolü yapmak,
kayıt sırasında oluşabilecek veritabanı hatalarına karşı yeterli değildir. Transaction, bütün
kayıtları tek iş birimi yapar: son kayıtta hata olsa bile tamamı geri alınır. Bu nedenle callback
içinde normal repository yerine transaction manager'ın repository'leri kullanılır.

Testler:

- `cd api && npm test -- --runInBand src/teams/team-shifts.spec.ts src/common/filters/all-exceptions.filter.spec.ts`
- `cd workforce-service && npm test -- --runInBand src/shifts/team-shifts.spec.ts`
- PostgreSQL: `cd workforce-service && npm test -- --runInBand src/shifts/shifts-list.integration.spec.ts`

PostgreSQL testi birden fazla çakışan üyeyi, hiçbir yeni kayıt yazılmamasını, kayıt hatasında rollback'i,
pasif üyelerin dışlanmasını ve eşzamanlı toplu istekleri kapsar. Önceki bölümdeki test bağlantısını kullanır.


Ortak kilitleme birim testleri:
`cd workforce-service && npm test -- --runInBand src/shifts/shift-locking.spec.ts`

PostgreSQL entegrasyon dosyası ayrıca tekil–tekil, tekil–toplu, güncelleme–oluşturma,
güncelleme–güncelleme ve personel değiştirme–oluşturma yarışlarını kapsar.

## MWFM-31 — İş Emri Durum Yönetimi ve Geçmiş Kaydı

### Durum makinesi (B19)

İş emirlerinin izin verilen durum geçişleri merkezi olarak
`workforce-service/src/work-orders/constants/work-order-transitions.ts` dosyasında tanımlanır.

| Mevcut durum | Yeni durum | Ek kural |
|---|---|---|
| `OPEN` | `ASSIGNED` | Aktif ekip ve en az bir aktif üye zorunludur. |
| `OPEN` | `CANCELLED` | İptal nedeni zorunludur. |
| `ASSIGNED` | `IN_PROGRESS` | Ek koşul yoktur. |
| `ASSIGNED` | `OPEN` | Ekip ataması kaldırılır. |
| `ASSIGNED` | `CANCELLED` | İptal nedeni zorunludur. |
| `IN_PROGRESS` | `COMPLETED` | Ek koşul yoktur. |
| `IN_PROGRESS` | `CANCELLED` | İptal nedeni ve ADMIN yetkisi zorunludur. |

Tabloda bulunmayan geçişler `409 Conflict` hatasıyla engellenir. `OPEN → ASSIGNED`
geçişinde ekip bulunamazsa `404`; ekip pasifse veya aktif üyesi yoksa `409` döner.

### Audit log ve transaction

Her durum değişikliği `workforce.work_order_status_history` tablosuna kaydedilir. Geçmiş kaydı:

- İş emri ID'sini,
- önceki ve yeni durumu,
- ilgili ekip ID'sini,
- değişiklik nedenini,
- işlemi yapan hesabın ID'sini,
- işlem zamanını

içerir.

İş emrinin güncellenmesi ve geçmiş kaydının eklenmesi aynı PostgreSQL transaction'ı içinde
gerçekleştirilir. Geçmiş kaydı oluşturulamazsa durum değişikliği de rollback edilir. Yeni bir iş emri
oluşturulduğunda ilk geçmiş kaydı ekipsiz işlerde `null → OPEN`, ekip seçilen işlerde `null → ASSIGNED` olarak aynı transaction içinde oluşturulur. İlk atamada aktif ekip ve aktif üye kuralları uygulanır. Bildirim için atama olayı aynı transaction içinde outbox’a yazılır.

### Ekip pasifleştirme ve personel çıkarma kararı

**Durum: Onaylandı ve uygulandı.**

Açık iş emri: `OPEN`, `ASSIGNED` veya `IN_PROGRESS` durumundaki iş emri. Kurallar:

- Açık iş emri bulunan ekip pasife alınamaz ve silinemez (`409`).
- Açık iş emri bulunan ekibin son aktif personeli ekipten çıkarılamaz, pasife alınamaz ve silinemez (`409`).
  Başka bir ekibe aktarma, çıkarıp eklemekle yapıldığı için bu kurala tabidir. Pasif üyeler sayılmaz.
- Atamada ekip aktif olmalı ve en az bir aktif üyesi bulunmalıdır (B19).
- Geçmiş iş emirlerinin ekip bilgisi korunur: kapalı iş emri bulunan ekip de silinemez (`409`), pasife alınabilir.
  `work_order.team_id` yabancı anahtarı `ON DELETE RESTRICT`'tir (`RestrictWorkOrderTeamDelete1797700000000`).

**Eşzamanlılık.** Kontroller ve yazma aynı transaction'da, satır kilidi altında yapılır. Kilit sırası tüm
akışlarda aynıdır: `work_order → team → workforce_user`. Atama ekibi `FOR SHARE`, ekip pasifleştirme/silme,
üye çıkarma ve personel pasifleştirme/silme ekibi `FOR UPDATE` ile kilitler; bu yüzden birbiriyle yarışan
işlemler sırayla değerlendirilir ve sonuçta tutarsız veri oluşmaz. Ayrıntılar:
`workforce-service/src/teams/team-integrity.ts`; testler: `team-integrity.integration.spec.ts`.

### Yeni bir iş emri durumu ekleme

Yeni durum eklenirken şu bileşenler birlikte güncellenmelidir:

1. `work-order-status.enum.ts`: Yeni durum tanımlanır.
2. `work-order-transitions.ts`: İzin verilen geçişler, ek kurallar ve Türkçe durum karşılığı eklenir.
3. PostgreSQL migration: Veritabanındaki enum tipi güncellenir.
4. API Gateway `ChangeWorkOrderStatusDto`: Yeni durum API enum'una eklenir.
5. Unit testler: Yeni izinli ve izinsiz geçişler test edilir.
6. Swagger dokümantasyonu: Yeni durumun API üzerinden doğru gösterildiği kontrol edilir.

### API endpoint'leri

| Metot | Endpoint | Açıklama |
|---|---|---|
| `PATCH` | `/api/work-orders/:id/status` | İş emrinin durumunu değiştirir. |
| `GET` | `/api/work-orders/:id/history` | Durum geçmişini eskiden yeniye listeler. |

Durum geçmişi sonuçlarında işlemi yapan hesabın kullanıcı adı ile işlem zamanı da bulunur.

## WFM-36 — Personel Bazlı Aylık Puantaj

`GET /api/workforce-users/:id/timesheet?month=2026-11` (ADMIN, PLANNER, VIEWER)

`id` pozitif tamsayı, `month` `YYYY-MM` olmalıdır. Takvimi tanımsız yıllar `400`, bulunamayan personel `404` döner.
`GET /api/workforce-users/timesheet/calendar` aynı roller için desteklenen yılları döndürür. Arayüz ay seçicisini bu listeye göre sınırlar.

Varsayılan takvim 2026 ve 2027'yi kapsar. Yeni yıl eklemek veya bir yılı güncellemek için
`workforce-service/.env` dosyasındaki `TIMESHEET_HOLIDAYS_JSON` değişkenine yıl bazında tam tatil listesi
verin ve workforce servisini yeniden başlatın. Yapılandırılan yılın listesi varsa varsayılan listeyi
o yıl için tamamen değiştirir. Her kayıt `date` (YYYY-MM-DD), `name` ve `halfDay` (boolean) alanlarını
içerir. Aynı tarih bir yılda bir kez yazılabilir. Geçersiz yapılandırma açılışta reddedilir.

### Hesaplama kuralları

Bütün aralıklar `[startAt, endAt)`; yerel saat UTC+180 dakika (`DEFAULT_WORK_RULE_OPTIONS.utcOffsetMinutes`).

| Kategori | Kural |
|---|---|
| Toplam | Vardiyaların istenen ay içinde kalan süresi |
| Gece | Yerel 20.00–06.00 |
| Resmî tatil | Seçili yılın tatil takvimi kullanılır. Yarım gün tatiller 13.00'te başlar. |
| Hafta sonu | Cumartesi–pazar; tatile denk gelen süre yalnızca tatil sayılır |
| Fazla mesai | Pazartesi 00.00'da başlayan haftada zaman sırasıyla biriken çalışmanın 45 saati aşan kısmı |

Gece ve fazla mesai diğer kategorilerle örtüşebilir; kategori toplamı toplam süreye eşit olmak zorunda değildir.
Süreler dakika olarak, yuvarlanmadan hesaplanır; yalnızca yanıtta saate çevrilip bir ondalığa yuvarlanır.
Her satır (gün, hafta, ay) kendi dakikasından yuvarlanır; yuvarlanmış günlük değerler toplanmaz.

### Yanıt

```json
{
  "workforceUserId": 1,
  "month": "2026-10",
  "days": [{ "date": "2026-10-28", "totalHours": 8, "nightHours": 0, "holidayHours": 3, "weekendHours": 0, "overtimeHours": 0 }],
  "weeks": [{ "weekStart": "2026-10-26", "totalHours": 24, "overtimeHours": 0, "monthTotalHours": 18, "monthOvertimeHours": 0 }],
  "totals": { "totalHours": 18, "nightHours": 8, "holidayHours": 3, "weekendHours": 4, "overtimeHours": 0 }
}
```

- `days`: ayın bütün günleri; vardiyasız günler sıfırdır.
- `weeks`: ayı kapsayan tam haftalar (pazartesi). `totalHours` / `overtimeHours` **tam haftaya** aittir
  (ay dışındaki günler dahil). `monthTotalHours` / `monthOvertimeHours` aynı haftanın **istenen ay içindeki**
  bölümüdür. Fazla mesai her zaman tam haftanın birikimine göre belirlenir.
- `totals`: yalnızca istenen ay içinde kalan süre.

Servis, ayı kapsayan tam haftalarla **kesişen** bütün vardiyaları okur (`startAt < haftalarSonu AND endAt > haftalarBaşı`);
önceki pazar başlayıp pazartesiye taşan vardiyalar da gelir.

### İki algoritma

| Dosya | Yöntem | Kullanım |
|---|---|---|
| `shifts/calc/timesheet-reference.ts` | Dakika dakika referans | Yalnızca test ve performans karşılaştırması |
| `shifts/calc/timesheet-split.ts` | Aralık bölme (gün, 06.00, 20.00, tatil, ay sınırları ve haftalık 45 saat eşiği) | Serviste |

Kategori mantığı iki dosyada bağımsız yazılmıştır (referans: tarih metni ve `Date` alanları;
bölme: milisaniye aritmetiği ve tatil aralıkları). Ortak olan yalnızca tipler, tatil verisi ve dönem sınırlarıdır.

**Belirsizliklerde seçilen davranış:**

- **Çakışan vardiyalar:** Proje çakışmayı yazma sırasında engeller (`assertNoOverlap`), ancak doğrudan SQL ile
  oluşabilir. Puantajda aynı an **bir kez** sayılır (vardiyaların birleşimi).
- **Dakika altı hassasiyet:** API saniye ve milisaniyeli tarihleri kabul eder. Puantaj bunları yuvarlamaz;
  süreler kesirli dakika olabilir (ör. 19:59:30–20:00:45 → toplam 1,25, gece 0,75 dakika).

### Testler

```bash
cd workforce-service
npm test -- --runInBand src/shifts/calc/timesheet.spec.ts            # örnekler, sınırlar, 200 aylık karşılaştırma
npm test -- --runInBand src/shifts/timesheet.service.spec.ts
npm test -- --runInBand src/shifts/timesheet.integration.spec.ts     # PostgreSQL
cd ../api && npm test -- --runInBand src/workforce-users/timesheet.spec.ts
```

Karşılaştırma testi sabit seed (`20261119`) ile 200 aylık vardiya listesi üretir (`test/timesheet/timesheet-generator.ts`)
ve iki algoritmanın günlük, haftalık ve aylık dakika değerlerini yuvarlamadan karşılaştırır (tolerans 1e-6 dakika).
Entegrasyon testi örnek vardiyaları normal `createShift` yolundan yazar; çalışma kuralları açıktır,
yalnızca `Date.now` 1 Ekim 2026'ya sabitlenir.

### Performans

`cd workforce-service && pnpm bench:timesheet` — seed `20261119`, 1.000 personel × Ekim 2026
(26.095 vardiya), 3 ısınma + 10 ölçüm. Veri üretimi ve veritabanı ölçüme dahil değildir.

Ölçüm koşulları: Node v24.21.0, Apple M4 (10 çekirdek), macOS (Darwin 25.6.0), 24 GB RAM, 2026-11-19.

| Algoritma | Medyan | Min | Maks | Personel başına |
|---|---:|---:|---:|---:|
| Dakika dakika (referans) | 10.185,6 ms | 10.104,1 ms | 10.479,5 ms | 10,19 ms |
| Aralık bölme | 32,8 ms | 32,0 ms | 33,2 ms | 0,033 ms |

Aralık bölme medyanda yaklaşık **311 kat** daha hızlıdır.

## WFM-39 — Bildirimler: RabbitMQ ile asenkron haberleşme

workforce-service iş emri durumu değişince olayı outbox tablosuna kaydeder. notification-service
olayı kuyruktan alır ve bildirim yazar. İki servis birbirinin ayakta olmasına bağlı değildir.

### Olaylar

Kuyruk: `notification_events` (durable). Mesajlar persistent gönderilir; AMQP `message_id` = `eventId`,
`correlation_id` = isteğin correlation id'si. Sözleşme iki yerde aynı tutulur:
`workforce-service/src/events/work-order-events.ts` ve `notification-service/src/common/events/work-order-events.ts`.

| Olay | Ne zaman | Gövde |
|---|---|---|
| `workOrderStatusChanged` | Her durum değişikliğinde | `workOrder { id, code, title, version }`, `fromStatus`, `toStatus`, `teamId`, `reason`, `changedById` |
| `workOrderAssigned` | Ayrıca `OPEN → ASSIGNED` geçişinde | `workOrder { …, priority, dueAt }`, `team { id, name }`, `members [{ id, firstname, lastname }]`, `assignedById` |

Her olayda ayrıca `eventId` (UUID, her olay için ayrı), `eventVersion`, `occurredAt` ve `correlationId` bulunur (P8).
`members` atama ile **aynı transaction içinde** okunan aktif üyelerdir; notification-service workforce-service'e geri sormaz.

### Transactional outbox

Durum değişikliği, geçmiş kaydı ve ilgili olaylar aynı PostgreSQL transaction'ında kaydedilir.
Arka plan yayıncısı `workforce.work_order_outbox` tablosunu saniyede bir kontrol eder. Birden fazla
servis kopyası çalışırken `FOR UPDATE SKIP LOCKED` aynı satırın eşzamanlı yayınlanmasını önler.

Yayın denemesi `RABBITMQ_PUBLISH_TIMEOUT_MS` ile sınırlıdır. Başarısız olay en az 5 saniye sonra
aynı `eventId` ile tekrar denenir. Broker onayından sonra satır silinir. Onay ile silme arasında
süreç kapanırsa olay tekrar gönderilebilir ve notification-service ikinci teslimatı tekilleştirir.
RabbitMQ kapalıyken yeni atamalar kaydedilmeye devam eder; bekleyen olaylar servis yeniden
başlasa da PostgreSQL'de kalır.

### Tüketim: manuel ack ve tekrar gelen olay (P8)

notification-service `noAck: false` ile dinler. Mesaj yalnızca bildirim kaydı başarıyla yazıldıktan sonra
ack'lenir (`notifications/manual-ack.ts`):

| Durum | Davranış |
|---|---|
| Kayıt yazıldı (ya da olay zaten işlenmişti) | `ack` → kuyruktan silinir |
| İşleme hatası | 1, 5 ve 15 saniye beklemeli üç yeniden deneme. Son deneme de başarısızsa dead-letter kuyruğuna taşınır. |
| Geçersiz olay veya tanımsız olay türü | Doğrudan dead-letter kuyruğuna taşınır. |
| Hedef kuyruğa yayın başarısız | Orijinal mesaj `nack(requeue=true)` ile geri alınır. |
| Servis ack'ten önce çöktü | RabbitMQ mesajı kendisi kuyruğa geri koyar |

Dead-letter kuyruğu notification-service başlarken oluşturulur. Varsayılan adı
`notification_events.dead-letter` ve ana kuyruğun adından türetilir. Mesajın orijinal gövdesi ve
kimliği korunur. `notification-failure-reason`, `notification-source-queue` ve
`notification-failed-at` başlıkları RabbitMQ yönetim ekranında inceleme için kullanılabilir.
Yeniden deneme ve dead-letter gönderimleri broker tarafından onaylanınca orijinal teslimat ack'lenir.
Hedefe yönlendirilemeyen veya onayı alınamayan mesaj kaynak kuyruğa geri alınır.

RabbitMQ "en az bir kez" teslim eder; aynı olay iki kez gelebilir. `notification` tablosunda
`(event_id, workforce_user_id)` tekil kısıtı vardır ve kayıt `INSERT … ON CONFLICT DO NOTHING` ile yazılır.
İkinci teslimatta hiçbir satır eklenmez, mesaj yine ack'lenir. Kontrolü veritabanı yaptığı için iki tüketici
aynı olayı aynı anda işlese de bildirim bir kez oluşur.

> `eventId` tablo genelinde değil **personel başına** tekildir: bir `workOrderAssigned` olayı ekibin her aktif
> üyesi için ayrı satır üretir, bu satırların hepsi aynı `eventId`'yi taşır.

`workOrderStatusChanged` şimdilik bildirim üretmez; loglanır ve ack'lenir.

### notification-service

- HTTP portu açmaz. Bir Nest uygulamasına iki microservice bağlanır: RabbitMQ (olaylar) ve TCP `4002`
  (okuma). Handler'lar transport ile sınırlıdır (`@EventPattern(…, Transport.RMQ)`,
  `@MessagePattern(…, Transport.TCP)`); kuyruktan okuma isteği, TCP'den olay gönderilemez.
- Kendi `notification` şeması ve migration'ı vardır. Migration kayıtları `notification_migrations`
  tablosunda tutulur (workforce-service'in `migrations` tablosuyla karışmasın diye).
- Loglarda her olay için `eventId` ve `correlationId` görünür:

```text
LOG [NotificationEventsController] workOrderAssigned eventId=… correlationId=adim1-kuyruk workOrderId=3 teamId=30 members=2 created=2 duplicate=0
```

### Okuma

`GET /api/notifications?workforceUserId=1` (ADMIN, PLANNER, VIEWER). api bu isteği workforce-service'e değil,
notification-service'e TCP ile gönderir. En yeni 100 bildirim, yeniden eskiye döner. `workforceUserId`
pozitif tamsayı değilse `400`, notification-service kapalıysa `503`.

### Nasıl denenir?

1. `docker compose up -d`, workforce-service ve api çalışıyor; **notification-service durdurulmuş**.
2. Aktif üyesi olan bir ekibe bir iş emri atayın (`PATCH /api/work-orders/:id/status`, `status: ASSIGNED`).
3. `http://localhost:15672` → **Queues** → `notification_events`: `Ready` sütununda 2 mesaj bekler
   (`workOrderStatusChanged` + `workOrderAssigned`).
4. notification-service'i başlatın: mesajlar işlenir, kuyruk boşalır, loglarda `created=<üye sayısı>` görünür.
   `GET /api/notifications?workforceUserId=<üye id>` bildirimi döner.
5. `docker compose stop rabbitmq` ve yeni bir atama yapın: atama `200` döner, workforce-service logunda
   outbox üzerinden tekrar deneneceği görünür. `docker compose start rabbitmq` ile geri açın ve aynı
   atamanın bildiriminin oluştuğunu doğrulayın.

### Testler

```bash
cd notification-service && pnpm test     # idempotency (PostgreSQL), manuel ack, TCP okuma, ayarlar
cd workforce-service && npm test -- --runInBand src/events src/work-orders/work-orders.service.spec.ts src/work-orders/work-orders-version.integration.spec.ts
cd api && npm test -- --runInBand src/notifications
```

| Kabul kriteri | Test |
|---|---|
| Aynı olay iki kez işlense de bildirim bir kez oluşur | `notifications.integration.spec.ts` (art arda, eşzamanlı ve iki teslimat + ack) |
| Bildirim yazılmadan mesaj silinmez | `notification-events.controller.spec.ts` |
| Geri alınan işlem için olay yayınlanmaz | `work-orders-version.integration.spec.ts` (gerçek FK hatası → rollback), `work-orders.service.spec.ts` |
| Broker hatasından sonra aynı olay yeniden gönderilir | `work-orders-version.integration.spec.ts` (PostgreSQL ve sahte yayıncı) |
| Correlation id olayla taşınır | `work-order-events.publisher.spec.ts`, `notification-events.controller.spec.ts` |

PostgreSQL testi varsayılan olarak `127.0.0.1:5433/mini_wfm`'e bağlanır, kendi şemasını oluşturup siler;
farklı veritabanı için `NOTIFICATIONS_TEST_DATABASE_URL`.

### Mentora anlatım: `send` ile `emit` farkı

| | `send` (`@MessagePattern`) | `emit` (`@EventPattern`) |
|---|---|---|
| Model | İstek–cevap | Olay (ateşle ve unut) |
| Gönderen | Cevabı bekler; karşı taraf kapalıysa hata/zaman aşımı alır | Cevap beklemez; yalnızca mesajın broker'a teslimini bilir |
| Karşı taraf | Tek bir alıcı, cevap üretmek zorunda | Sıfır, bir ya da çok tüketici olabilir; cevap üretmez |
| Bağlılık | Zamansal bağlılık: iki servis aynı anda ayakta olmalı | Kuyruk araya girer; tüketici kapalıysa mesaj bekler |
| Bu projede | api → workforce-service / notification-service (TCP) | workforce-service → RabbitMQ → notification-service |

Bildirim için `send` kullansaydık iş emri ataması notification-service'in cevabını bekler, o servis kapalıyken
atama da başarısız olurdu. Outbox ile atama tamamlanır ve bildirim arka plandaki yayıncının
olayı RabbitMQ'ya iletmesiyle oluşur (eventual consistency).

## Geciken iş emirlerinin zamanlanmış kontrolü

workforce-service, kimse istek atmadan `OVERDUE_CHECK_CRON` aralığında (varsayılan 15 dakika) çalışan bir iş
içerir (`work-orders/overdue/`). Süresi geçmiş (`due_at <= şimdi`) ve kapanmamış (`OPEN`, `ASSIGNED`,
`IN_PROGRESS`) her iş emri için **bir kez** `workOrderOverdue` olayı yayınlar. notification-service bu olayla
iş emrinin ekibindeki aktif üyelere "İş emri gecikti" bildirimi yazar.

- Aralık ayardan gelir; bu yüzden `@Cron()` dekoratörü yerine iş açılışta `SchedulerRegistry` ile kaydedilir.
  Geliştirmede `.env` içinde `OVERDUE_CHECK_CRON=* * * * *` yapın.
- Her çalışma sonucu loglar (hiç kayıt yoksa da):

```text
LOG [OverdueCheckJob] Geciken iş emri kontrolü: 1 iş emri bulundu ve olayları outbox'a kaydedildi correlationId=overdue-check-… duration=28ms
```

### Bir iş emri için tek olay: `overdue_notified_at`

Migration `AddOverdueNotifiedAtToWorkOrder1795500000000`, `work_order` tablosuna `overdue_notified_at` kolonunu
ve yalnızca bekleyen kayıtları içeren kısmi bir index ekler. İş, kayıtları tek bir SQL ifadesiyle sahiplenir:

```sql
WITH due AS (
  SELECT id FROM workforce.work_order
  WHERE overdue_notified_at IS NULL AND status IN ('OPEN','ASSIGNED','IN_PROGRESS') AND due_at <= $1
  ORDER BY due_at, id LIMIT 500
  FOR UPDATE SKIP LOCKED
)
UPDATE workforce.work_order wo SET overdue_notified_at = $1 FROM due WHERE wo.id = due.id
RETURNING …
```

- Sahiplenilen kayıt sonraki çalışmalarda gelmez (`overdue_notified_at IS NULL` koşulu).
- Olaylar sahiplenme commit edildikten **sonra** yayınlanır. Olay, ekip ve aktif üye bilgisiyle birlikte sahiplenme
  transaction'ında outbox tablosuna yazılır.
- Sahiplenme `version` ve `updated_at` değerlerine dokunmaz. Bu bir sistem işaretidir; kullanıcının elindeki
  sürümü eskitip `409` almasına yol açmamalı. Bu yüzden TypeORM'un update builder'ı (version'ı artırır) yerine
  ham SQL kullanılır.
- `PATCH /api/work-orders/:id` ile `dueAt` ileri bir tarihe alınırsa `overdue_notified_at` aynı UPDATE'te
  `NULL` olur; yeni süre de geçerse tekrar bildirilir. Başka alanların güncellenmesi işareti değiştirmez.
- Bir çalışmada en fazla 500 kayıt alınır, kalanlar sonraki çalışmaya kalır. Bir çalışma aralıktan uzun sürerse
  aynı kopyada sıradaki tetikleme atlanır (üst üste binmez).

**Yayın başarısız olursa** olay outbox tablosunda kalır ve yeniden denenir. `eventId` iş emri ve
`dueAt` üzerinden türetilir. Böylece aynı olay tekrar ulaşırsa notification-service ikinci bildirimi
yazmaz. `dueAt` değişince yeni gecikme için ayrı bir olay kimliği üretilir.

### Nasıl denenir?

1. `workforce-service/.env` içinde `OVERDUE_CHECK_CRON=* * * * *` yapın, servisleri başlatın.
2. Bitiş tarihi 2–3 dakika sonra olan bir iş emri oluşturun ve aktif üyesi olan bir ekibe atayın.
3. Süre dolduktan sonraki ilk çalışmada logda `1 iş emri bulundu ve olayları outbox'a kaydedildi` görünür; notification-service
   logunda `workOrderOverdue … created=<üye sayısı>`. `GET /api/notifications?workforceUserId=<üye id>` bildirimi döner.
4. Sonraki çalışmalarda `0 iş emri bulundu` yazar; yeni bildirim oluşmaz.

### Testler

```bash
cd workforce-service
npm test -- --runInBand src/work-orders/overdue   # PostgreSQL entegrasyonu + zamanlanmış iş
npm test -- --runInBand src/config
cd ../notification-service && pnpm test
```

| Kabul kriteri | Test |
|---|---|
| Geciken her iş emri için tek olay | `overdue-work-orders.integration.spec.ts` (tekrar çalışma, iki kopya aynı anda) |
| Kapanmış iş emirleri için olay yok | `overdue-work-orders.integration.spec.ts` |
| Her çalışmada bulunan sayı loglanıyor | `overdue-check.job.spec.ts` |

### Mentorla konuşulacak: servisin birden fazla kopyası çalışsaydı?

Zamanlayıcı her kopyanın kendi içinde çalışır. 3 kopya varsa iş her 15 dakikada 3 kez tetiklenir.

- **Korumasız olsaydı:** Üç kopya da aynı geciken iş emirlerini bulur, her biri olay yayınlardı; her üye aynı
  gecikme için 3 bildirim alırdı. "Önce SELECT, sonra UPDATE" yazılsaydı da sorun kalırdı: kopyalar aynı satırları
  aynı anda okuyup ikisi de "henüz bildirilmemiş" görürdü.
- **Bu çözümde:** Sahiplenme tek ifadedir ve `FOR UPDATE SKIP LOCKED` kullanır. Bir kopyanın kilitlediği satırı
  diğer kopya beklemeden atlar; her iş emri tam olarak bir kopyaya düşer. Entegrasyon testi iki eşzamanlı
  çalışmayla bunu doğrular. İkinci güvenlik ağı: eventId sabit olduğu için aynı olay iki kez gitse bile
  notification-service bildirimi bir kez yazar.
- **Hâlâ kalanlar:**
  - Bütün kopyalar her aralıkta sorgu çalıştırır; işi biri yapar, diğerleri boş döner (gereksiz yük, ama küçük).
  - Kopyaların saatleri farklıysa "şimdi" değeri birkaç saniye kayabilir; sonuç değişmez, yalnızca zamanlama.
  - "Önceki çalışma sürüyor, atla" koruması kopya başınadır, kopyalar arası değildir; burada bu sorun değil,
    çünkü kopyalar arasında satır kilitleri koruyor.
- **Alternatifler:**
  - PostgreSQL advisory lock (`pg_try_advisory_lock`): yalnızca kilidi alan kopya işi çalıştırır.
  - Zamanlanmış işi ayrı, tek kopya çalışan bir worker sürecine taşımak.
  - Kubernetes CronJob gibi platformun zamanlayıcısı ya da lider seçimi.


## WFM-41 — Ekip Özet Raporu

`GET /api/reports/team-summary?from=&to=` (ADMIN, PLANNER, VIEWER). Aralık `[from, to)`, en fazla 31 gün. Her ekip için bir satır döner; hiç verisi olmayan ekipler de 0 değerleriyle listededir.

```json
{
  "from": "2026-11-01T00:00:00.000Z",
  "to": "2026-11-08T00:00:00.000Z",
  "teams": [
    {
      "teamId": 1,
      "teamName": "Alfa",
      "activeMemberCount": 2,
      "workOrders": { "OPEN": 1, "ASSIGNED": 2, "IN_PROGRESS": 1, "COMPLETED": 1, "CANCELLED": 1, "overdue": 3 },
      "shiftHours": 19
    }
  ]
}
```

### Kurallar

| Alan | Nasıl hesaplanır |
|---|---|
| `activeMemberCount` | Ekipteki `is_active = true` personel sayısı |
| `workOrders.<DURUM>` | `due_at` değeri `[from, to)` içinde olan ve ekibe atanmış iş emirleri, duruma göre |
| `workOrders.overdue` | Aynı iş emirlerinden `due_at < şimdi` ve COMPLETED/CANCELLED olmayanlar (listedeki `isOverdue` ile aynı kural) |
| `shiftHours` | Vardiya, rapor aralığı ve personelin ekip üyeliğinin kesişen saatleri. Ekip değişimi vardiyanın ortasına denk gelirse süre ekiplere bölünür. Ekipsiz süreler sayılmaz. Pasif personelin üyelik dönemindeki saatler de sayılır. Sonuç 2 basamağa yuvarlanır. |

Üyelik geçmişi, personelin ekip alanı değiştiğinde aynı PostgreSQL transaction'ında kaydedilir.
Migration öncesindeki üyelik değişiklikleri bilinmediğinden ilk kayıt mevcut ekipten türetilir ve
geçmiş vardiyalara da uygulanır. Rapor mevcut ekipleri listeler.

### Tek sorgu

Rapor, ekip sayısından bağımsız olarak **tek bir SQL sorgusuyla** üretilir ([team-summary.service.ts](workforce-service/src/reports/team-summary.service.ts)). Üye, iş emri ve vardiya sayıları ayrı CTE'lerde kendi başlarına `GROUP BY team_id` ile toplanır, sonra `team` tablosuna `LEFT JOIN` edilir:

- Üç tabloyu doğrudan join'leyip sonra gruplamak satırları çoğaltırdı (3 üye × 4 iş emri = 12 satır, sayılar şişer).
- `LEFT JOIN` + `COALESCE(..., 0)`: verisi olmayan ekip de listeye girer.
- Durum sayıları tek taramada koşullu sayma ile alınır: `COUNT(*) FILTER (WHERE status = 'OPEN')`.

### Elle kontrol (DBeaver)

```sql
-- Bir ekibin durum sayıları
SELECT status, COUNT(*) FROM workforce.work_order
WHERE team_id = 1 AND due_at >= '2026-11-01T00:00:00Z' AND due_at < '2026-11-08T00:00:00Z'
GROUP BY status;

-- Geciken
SELECT COUNT(*) FROM workforce.work_order
WHERE team_id = 1 AND due_at >= '2026-11-01T00:00:00Z' AND due_at < '2026-11-08T00:00:00Z'
  AND due_at < now() AND status NOT IN ('COMPLETED', 'CANCELLED');

-- Aralık içindeki vardiya ve ekip üyeliğinin ortak süresi
SELECT SUM(EXTRACT(EPOCH FROM (
  LEAST(s.end_at, '2026-11-08T00:00:00Z', m.ended_at) -
  GREATEST(s.start_at, '2026-11-01T00:00:00Z', m.started_at)
))) / 3600
FROM workforce.shift s
JOIN workforce.team_membership m ON m.workforce_user_id = s.workforce_user_id
WHERE m.team_id = 1
  AND s.start_at < '2026-11-08T00:00:00Z' AND s.end_at > '2026-11-01T00:00:00Z'
  AND m.started_at < LEAST(s.end_at, '2026-11-08T00:00:00Z')
  AND (m.ended_at IS NULL OR m.ended_at > GREATEST(s.start_at, '2026-11-01T00:00:00Z'));
```

workforce-service'te TypeORM `logging: 'all'` açık olduğundan, rapor isteği sırasında logda tek bir `query:` satırı görünür.

### Testler

[team-summary.integration.spec.ts](workforce-service/src/reports/team-summary.integration.spec.ts) gerçek PostgreSQL'de, ayrı bir şemada bilinen bir veri seti kurar ve şunları kontrol eder: durum ve geciken sayıları, aralık sınırları (`from` dahil, `to` hariç), kısmen aralığa giren vardiyaların kırpılması, verisi olmayan ekibin 0 ile gelmesi, 3 ekipte de 23 ekipte de tek sorgu çalışması ve geçersiz aralıkların reddedilmesi. API'deki query doğrulaması [team-summary.spec.ts](api/src/reports/team-summary.spec.ts) dosyasında test edilir.


## Redis anahtarları

| Anahtar | Değer | TTL |
| --- | --- | --- |
| `geo:geocode:v1:<normalize-sorgu>` | JSON adres sonuç dizisi | Sonuç varsa 30 gün (2.592.000 sn), boş diziyse 1 gün (86.400 sn) |

Sorgu kırpılır, art arda gelen boşluklar teke indirilir ve Türkçe kurallarla küçük harfe çevrilir. Redis varsayılan adresi yerelde `redis://127.0.0.1:6379`, Compose ağı içinde `redis://redis:6379` olur. İki servis de Redis kapalıyken açılabilir.

### Adres aramasını doğrulama

1. `docker compose up -d redis` ile Redis'i açın. `docker compose exec redis redis-cli` içinde sırasıyla `SET mini-wfm:deneme merhaba EX 60`, `GET mini-wfm:deneme`, `TTL mini-wfm:deneme` ve `DEL mini-wfm:deneme` çalıştırın.
2. API'nin `.env` dosyasında `NOMINATIM_BASE_URL` değerini kullanacağınız Nominatim örneğine ayarlayın ve API'yi yeniden başlatın. Bu ayar boşsa önbellekte bulunmayan aramalar HTTP 503 döner. Kamusal örneği seçerseniz aramaları kullanıcı başlatmalı, sonuçların gösterildiği yerde OpenStreetMap atfı yer almalı ve uygulama genelinde saniyede en fazla bir istek gönderilmelidir. Yazarken otomatik tamamlama için kamusal örnek kullanılamaz. [Nominatim kullanım politikası](https://operations.osmfoundation.org/policies/nominatim/)
3. Swagger'da yetkilendikten sonra `GET /api/geo/geocode?q=İSTİKLAL%20CADDESİ` isteğini iki kez gönderin. Önbellek başlangıçta boşsa sırasıyla `provider` ve `cache` beklenir. Kalan süreyi `docker compose exec redis redis-cli TTL 'geo:geocode:v1:istiklal caddesi'` ile kontrol edin.
4. `docker compose stop redis` ile Redis'i durdurun. `/api/health` yanıtında `redis: "down"` görünür. Sağlayıcı erişilebiliyorsa aynı adres her seferinde `source: "provider"` ile döner. `docker compose start redis` ile Redis'i yeniden açın.

İstek aralığı tek API sürecinin belleğinde tutulur. Birden fazla API kopyasında uygulama genelindeki sınırı korumak için paylaşılan bir hız sınırlayıcı veya tek bir sağlayıcı kuyruğu gerekir.

### Envanter grafı

Yerel Neo4j Browser [localhost:7474](http://localhost:7474) adresinde açılır. Kullanıcı adı `neo4j`, parola kök `.env`'deki `NEO4J_PASSWORD`.

```bash
docker compose --profile app up -d --build --wait
docker compose exec -T graph-service node dist/rebuild.js
```

Rebuild, graf verisini PostgreSQL’den baştan üretir ve önceki graf verisini değiştirir. Yerel çalışan workforce TCP adresini `WORKFORCE_SERVICE_HOST` ve `WORKFORCE_SERVICE_PORT` ile ayarladığında aynı komutu `cd graph-service && pnpm build && pnpm graph:rebuild` ile çalıştırabilirsin.

Browser’da envanter düğümlerini ve ilişkilerini görmek için `MATCH (n) WHERE n:Warehouse OR n:Material OR n:Team OR n:WorkOrder OPTIONAL MATCH (n)-[r]->(m) RETURN n,r,m` çalıştır. `GraphRevision` ve `GraphProjection` düğümleri, eski olayları ayıklamak için tutulan projeksiyon kayıtlarıdır.

Kesinti demosunda `docker compose stop graph-service` çalıştır, ardından Swagger’dan bir stok hareketi yap. `docker compose start graph-service` sonrasında bekleyen olay tüketilir. Graf testleri için Docker çalışırken `cd graph-service && pnpm build && pnpm test` kullan.

Geçersiz olaylar özgün mesaj içeriğiyle `inventory-graph.dead-letter` kuyruğuna ayrılır. Neo4j’ye erişilemiyorsa geçerli olay ana kuyrukta tekrar denenir. Kuyruk durumunu şu komutla inceleyebilirsin.

```bash
docker compose exec -T rabbitmq rabbitmqctl list_queues name messages_ready messages_unacknowledged consumers
```

Neo4j Browser’da Cypher alıştırması için aşağıdaki sorguları sırayla çalıştır. Son sorgu yalnızca alıştırma etiketine sahip iki düğümü siler.

```cypher
MERGE (:GraphBrowserExercise {code: 'WFM-DEMO-A'})
MERGE (:GraphBrowserExercise {code: 'WFM-DEMO-B'});
MATCH (n:GraphBrowserExercise) RETURN n;
MATCH (n:GraphBrowserExercise)
WHERE n.code IN ['WFM-DEMO-A', 'WFM-DEMO-B']
DELETE n;
```

Mentor demosunda PostgreSQL’in koşullu stok düşümü, stok hareketi ve outbox kaydını tek transaction’da yazdığını göster. Neo4j kapalıyken aynı stok işlemi PostgreSQL’de tamamlanır. Neo4j açıldığında kuyruk grafı günceller ve rebuild aynı verileri PostgreSQL’den yeniden kurabilir.
