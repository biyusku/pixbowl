# Beslenme Takibi

Beslenme takip sistemi: site, REST API ve Claude'un kullandığı uzak MCP sunucusu. Hepsi tek Node servisi, veriler PostgreSQL'de ve her satırın bir sahibi var. Hesap açma ekranları henüz yok; şimdilik tek kişi, passkey ile girer.

Belgeler: [gereksinimler](docs/gereksinimler.md), [kararlar](docs/kararlar.md), [son durum](docs/durum.md).

## Yerelde çalıştırma

Gerekenler: Node 22.12 ya da üstü bir 22 sürümü, pnpm 12 ve Docker.

```bash
pnpm install
```

Veritabanını aç (PostgreSQL 18, yalnızca bu bilgisayardan erişilir, bağlantı noktası 5433):

```bash
docker compose up -d --wait
```

`.env.example` dosyasını `.env` adıyla kopyala. `BETTER_AUTH_SECRET` ve `SETUP_TOKEN` değerlerini dosyada yazan komutlarla üretip doldur; `DATABASE_URL` hazırdır. Sonra:

```bash
pnpm dev
```

Tablolar ve besin listesi sunucu ilk açılırken kurulur. Site http://localhost:3000 adresinde açılır. İlk passkey için http://localhost:3000/kurulum sayfasına git ve `SETUP_TOKEN` değerini gir. `127.0.0.1` kullanma: passkey `localhost` adına bağlıdır.

Siteyi Google olmadan ve dolu görmek için, sunucu açıkken ikinci bir uçbirimde:

```bash
pnpm sample
```

Komut "Örnek Hesap" adlı bir hesap açar, bugüne kayıtlar yazar ve bir bağlantı verir; bağlantıyı tarayıcıda açınca o hesapla girersin. Başka hesapların kayıtlarına dokunmaz. Yeniden çalıştırınca yeni bağlantı verir, kayıtları çoğaltmaz.

Örnek kayıtlar gerçeklerle karışmasın: gerçek kullanıma geçerken sunucuyu durdur, veritabanını sıfırla ve passkey'i yeniden ekle. Bu komut yereldeki **bütün** kayıtları siler:

```bash
docker compose down --volumes
```

| Komut | Ne yapar |
|---|---|
| `pnpm dev` | Sunucu (3001) ve Vite (3000). Tarayıcıda yalnızca 3000 kullanılır |
| `pnpm test` | Hızlı testler. Yukarıdaki veritabanı sunucusu açık olmalı; testler orada kendi veritabanlarını açar, seninkine dokunmaz |
| `pnpm test:browser` | Derler, gerçek Chrome'da sanal passkey ile dener. Ağ, veritabanı sunucusu ve kurulu Chrome gerekir |
| `pnpm sample` | Dolu bir örnek hesap açar ve ona giren tek kullanımlık bir bağlantı yazar. Yalnızca yerelde çalışır |
| `pnpm shots` | Derler, örnek veriyle doldurulmuş sayfanın telefon görüntülerini [docs/ekran](docs/ekran) altına yazar. Veritabanı sunucusu ve kurulu Chrome gerekir |
| `pnpm typecheck` | Sunucu ve site tip denetimi, beklenmesi unutulmuş işlem (Promise) denetimi |
| `pnpm build`, `pnpm start` | Yayındaki hali. `start` ortam değişkenlerini kabuktan alır, `.env` okumaz |
| `pnpm db:generate <ad>` | Better Auth şemasını yeniden üretir ve `drizzle/` altına göç yazar |

Göçler sunucu açılırken kendiliğinden çalışır. Bellek azsa testleri sınırlı koş: `pnpm test --maxWorkers=2`; iki test paketini aynı anda koşma. Testler başka bir sunucuda koşacaksa adresi `TEST_DATABASE_URL` ile verilir.

## Railway'e yayın

Yapı tanımı kökteki `Dockerfile`'dır, Railway onu kendisi bulur. Geri kalanlar panelden bir kez ayarlanır.

1. **Servis:** Proje oluştur ve bu depoyu bağla. Eksik değişken yüzünden ilk yayının hata vermesi normal.
2. **Veritabanı:** Projeye PostgreSQL 18 ekle. Sunucu tabloları açılışta kendisi kurar.
3. **Alan adı:** Settings > Networking altından alan adını belirle. Passkey ve Claude bağlantısı bu adrese bağlıdır; sonradan değişirse ikisi de yeniden kurulur.
4. **Değişkenler:**

   | Ad | Değer |
   |---|---|
   | `APP_URL` | `https://` ile başlayan site adresi, sonunda `/` yok |
   | `DATABASE_URL` | Postgres servisinin aynı adlı değişkenine başvuru: `${{Postgres.DATABASE_URL}}` |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32` çıktısı |
   | `SETUP_TOKEN` | `openssl rand -hex 32` çıktısı (geçici) |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15`. Yayın sırasında süren isteklerin bitmesine izin verir |

5. **Ayarlar:** Healthcheck Path `/health`; veritabanına ulaşılamıyorsa hata verir. Serverless kapalı kalsın: uyuyan servis Claude'un 10 saniyelik süre sınırını aşabilir.
6. **Yayınla**, sonra `https://<adres>/kurulum` sayfasında passkey'i ekle.
7. **`SETUP_TOKEN` değişkenini sil.** Silinince passkey kaydı tamamen kapanır.
8. **Yedek:** Railway'in kendi yedeği yalnızca Pro planında açılır (Postgres servisi, Backups bölümü). Pro yoksa bugün yedek yoktur; veritabanının günlük kopyası [yayın parçasında](docs/kararlar.md#parça-planı) kurulacak. Gerçek kayıt girmeden önce biri hazır olmalı.

### Claude'a bağlama

https://claude.ai/customize/connectors sayfasını aç ve özel bağlayıcı (custom connector) ekle. Adres: `https://<adres>/mcp`. İstemci kimliği ve gizli anahtar alanları boş kalır. Açılan sayfada passkey ile giriş yap, adresin `claude.ai` olduğunu görüp izin ver.

### Passkey kaybolursa

`SETUP_TOKEN` değişkenini yeniden tanımla, `/kurulum` sayfasından yeni passkey ekle, değişkeni yine sil. Veriler etkilenmez.

### Günlükler

Her istek tek satır JSON'dur. `"event":"mcp"` satırları hangi istemcinin hangi protokol sürümüyle hangi aracı çağırdığını gösterir. Araç girdileri, sorgu bölümleri ve belirteçler yazılmaz.

### Yayından sonra bakılacaklar

- **Günlükte "Rate limiting could not determine a client IP" uyarısı varsa** Railway'den `x-real-ip` başlığı gelmiyor demektir. Hız sınırı o zaman herkes için tek ortak kovaya düşer: bir yabancının denemeleri seni de kilitleyebilir.
- **claude.ai bağlanamıyorsa** önce `"event":"http"` satırlarında 404 alan `/.well-known` isteklerine bak. Yetkilendirme sunucusu metadata'sı yalnızca `/.well-known/oauth-authorization-server/api/auth` adresindedir, kökteki `/.well-known/oauth-authorization-server` 404 döner.
- **Aynı durumda `"event":"oauth_client_rejected"` satırı varsa** istemci belgesi `claude.ai` dışında bir alan adından gelmiştir. Alan adı satırda yazar; izin verilen adres `src/server/auth/client-origin.ts` içindedir.
