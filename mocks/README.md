# Mini WFM demo verisi

`seed.sql` PostgreSQL 16 içindir. İki servisin migration'ları uygulandıktan sonra, mevcut yerel geliştirme veritabanında, proje kökünden çalıştırın. Uygulama kendi API'leri üzerinden aynı PostgreSQL kayıtlarını okur. Ekip önerisi, rotasyon önizlemesi, rapor ve puantaj servisler tarafından hesaplanır.

```sh
docker compose exec -T postgres psql -X -U postgres -d mini_wfm < mocks/seed.sql
```

Yerel PostgreSQL kullanıyorsanız:

```sh
psql -X -h localhost -p 5433 -U postgres -d mini_wfm -f mocks/seed.sql
```

Seed bir transaction içinde çalışır ve oluşturduğu kayıtların kimliklerini `workforce.demo_seed_records` tablosuna yazar. Bir yükleme varken tekrar çalıştırıldığında kayıt eklemez. Takvim tarihleri yükleme anında İstanbul saatine göre belirlenir. `demo.*` kullanıcı adları, `DEMO-*` sicilleri ve `Demo ·` ekip adları bu veri setine ayrılmıştır.

## Demo verisini kaldırma

Temizlikten önce uygulamada düzenleme yapmayı bırakın. Docker Compose ile önce `api` ve `workforce-service` servislerini durdurun. RabbitMQ yönetim ekranında `notification_events` kuyruğunda bekleyen ve onaylanmamış mesajlar sıfıra inene kadar `notification-service` çalışsın. Ardından onu da durdurup temizliği çalıştırın. Daha sonra elle tekrar gönderilecek demo ölü mektup mesajlarını saklamayın.

```sh
docker compose --profile app stop api workforce-service
# notification_events kuyruğu boşaldıktan sonra
docker compose --profile app stop notification-service
docker compose exec -T postgres psql -X -U postgres -d mini_wfm < mocks/cleanup.sql
docker compose --profile app start workforce-service notification-service api
```

Yerel servisleri terminalden çalıştırıyorsanız aynı sırayla durdurup PostgreSQL'e doğrudan bağlanın:

```sh
psql -X -h localhost -p 5433 -U postgres -d mini_wfm -f mocks/cleanup.sql
```

Temizlik seed kayıtlarını, bunların geçmiş kayıtlarını, ilgili bildirimleri ve bekleyen outbox olaylarını kaldırır. Demo hesaplarından sonradan oluşturulan vardiya veya iş emri gibi ek kayıtlar envantere dahil değildir. Bu kayıtlar, demo ekiplerine bağlanan gerçek kayıtlar ve son aktif yönetici gibi bağımlılıklar varsa işlem tamamıyla geri alınır. Bağımlılıkları inceleyip çözdükten sonra tekrar çalıştırın. Envantersiz eski yüklemeler de otomatik temizlenmez. Temizlikten sonra `seed.sql` yeniden çalıştırılabilir. Önceden yüklenmiş demo kayıtlarına harita konumlarını eklemek için migration sonrasında temizleyip seed’i yeniden yükleyin.

## Giriş

Dört hesabın demo parolası `WfmDemo2026!`. Bu ortak parola sebebiyle veri setini yalnızca yerel geliştirmede kullanın.

| Hesap | Rol | Senaryo |
|---|---|---|
| `demo.admin` | ADMIN | Hesap, ekip, personel ve planlama işlemleri |
| `demo.planlayici` | PLANNER | Vardiya, rotasyon ve iş emri yönetimi. Oturum sürümü 2. |
| `demo.izleyici` | VIEWER | Liste, detay, takvim, bildirim ve rapor okuma |
| `demo.pasif` | VIEWER | Pasif hesapla giriş reddi |

## Veri kapsamı ve beklenen sonuçlar

| Alan | Kayıt ve kontrol |
|---|---|
| Ekipler ve personel | 6 ekip ve 32 personel. Türkçe karakterli arama, sayfalama, telefonlu/telefonsuz kayıtlar, pasif ve ekipsiz personel. **Kayıtsız Bölge** üyesiz ve aktif, **Arşiv** pasif. **Anadolu Elektrik** aktif ve pasif üyeleri birlikte gösterir. |
| Üyelik geçmişi | **Ada Çelik (DEMO-006)** yükleme haftasının pazartesi günü saat 12.00'de **Anadolu Elektrik** ekibinden **Avrupa Altyapı** ekibine geçer. 08.00–16.00 vardiyasının 4 saati her ekibe yazılır. **Seda Aslan (DEMO-012)** vardiyasının 8 saati puantajda görünür, ekip raporuna yazılmaz. |
| Vardiya ve puantaj | 255 vardiya. Önceki 4 hafta, yükleme haftası ve sonraki hafta için gündüz vardiyaları. **Selin Demir (DEMO-007)** gece, hafta sonu ve pazar–pazartesi geçişini gösterir. **Arda Aydın (DEMO-008)** yükleme haftasında 50 saat çalışır, 5 saati fazla mesaidir. **Cem Güneş (DEMO-011)** ay sınırından geçen vardiyada iki aya bölünür. |
| Tatil puantajı | **Deniz Işık (DEMO-010)** için 28 Ekim 2026 10.00–18.00 vardiyasının 5 saati, 29 Ekim 2026 vardiyasının tamamı tatil saatidir. 1 Ocak 2027 için de 8 saatlik tatil vardiyası bulunur. |
| İş emirleri | 45 emir, 131 geçmiş satırı, 4 öncelik ve 5 durum. 36 emir İstanbul’da örnek saha konumuna sahip. **İş Emirleri → Harita** görünümünde ekip, öncelik, durum ve gecikme filtreleri denenebilir. **Fiber hat güzergâhı** atamanın geri alınmasını, **Acil jeneratör kurulumu** ADMIN tarafından devam eden işin iptalini gösterir. Geçmişteki bitiş tarihi tamamlanmış veya iptal edilmiş emri geciken yapmaz. |
| Ekip önerisi | Gelecekte biten **Pano sıcaklık alarmı** için aktif vardiya kapasitesi, açık ve geciken iş yükü puana yansır. **Kayıtsız Bölge** ve **Mobil Destek** kapasitesiz görünür. **Kesinti ihbarı incelemesi** geçmiş bitiş tarihi nedeniyle kapasite üretmez. |
| Bildirim ve outbox | Atama ve gecikme bildirimleri olay anındaki aktif üyelere yazılır. **Trafo yağ seviyesi kontrolü** ataması aynı olay kimliğiyle tekrar yayınlanabilir. **Araç envanter kontrolü** ilk teslimatı bekler ve **Mobil Destek** ekibinin 3 aktif üyesine bildirim üretir. **Gecikme kontrolü bekleyen iş** sonraki gecikme taramasında yakalanır. |
| Rapor ve CSV | Varsayılan aralıkta ay başı 00.00'daki **Rapor başlangıcındaki sayaç kaydı** dahil, ertesi gün 00.00'daki **Rapor bitişindeki sayaç kaydı** hariçtir. **Kayıtsız Bölge** sıfır değerlerle görünür. Rapor ekranında tarih filtreleri, ekip satırları ve CSV çıktısı kontrol edilebilir. |

## İstekle denenen senaryolar

- **Rotasyon:** `POST /api/teams/{id}/rotation-plan` ile **Mobil Destek** ekibinde ileri tarihli bir gün için 08.00–16.00 arası 2 kişilik slot önizleyin. 4 kişi istenirse 1 açık yer görünür ve `apply: true` isteği 409 döner. 2 kişilik plan `apply: true` ile vardiya kimlikleri döndürür. Boş bir tarih seçerek aynı ekipte toplu vardiya kaydını da deneyebilirsiniz.
- **Vardiya kuralları:** İleri tarihli mevcut bir **Ece Yılmaz** vardiyasının içine ikinci vardiya ekleyerek çakışmayı, 16.00'da biten vardiyanın ardından 20.00–22.00 ekleyerek dinlenme ihlalini deneyin. Yükleme haftası pazartesi–cuma 50 saati olan **Arda Aydın** için gelecekteki cumartesiye 12 saat eklemek haftalık sınırı aşar. Alternatif olarak 8 saatlik cumartesi vardiyasının ardından pazar günü 1 saat ekleme 7 gün üst üste çalışma ihlali üretir.
- **İş emri kuralları:** Açık bir iş emrini **Arşiv** veya **Kayıtsız Bölge** ekibine atamayı deneyin. Sürüm çakışması için aynı emri iki oturumda açıp ilk kayıttan sonra eski sürümle ikinci değişikliği gönderin. **Düşük gerilim saha testi** devam ederken PLANNER ile iptal isteği 403 döner. ADMIN iptalinde neden zorunludur.
- **Üyelik ve hesap:** **Seda Aslan** aktif bir ekibe eklenebilir. Mevcut bir ekip üyesini başka bir ekibe eklemek 409 döner. **Mobil Destek** gibi üyeli bir ekibi silmek de 409 döner. Planlayıcı oturumunu ayrı bir pencerede açıp ADMIN hesabıyla oturumları kapatın. Planlayıcının eski token'ı sonraki korumalı istekte 401 alır. Son aktif yönetici kuralı için ayrı bir veritabanında tek aktif ADMIN kalmalıdır.
- **Bildirim:** Tüketici ve yayıncı çalışırken outbox satırları başarıyla yayınlandıktan sonra silinir. **Mobil Destek** üyelerinde yeni atama bildirimi görünür. **Trafo yağ seviyesi kontrolü** için ikinci bildirim oluşmaz. Gecikme kontrolünden sonra **Gece Müdahale** üyeleri yeni gecikme bildirimi alır.
