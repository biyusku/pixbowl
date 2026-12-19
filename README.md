# Beslenme Takibi

Tek kullanıcılı beslenme takip sistemi: site, REST API ve Claude'un kullandığı uzak MCP sunucusu. Hepsi tek Node servisi, tek SQLite dosyası.

Belgeler: [gereksinimler](docs/gereksinimler.md), [kararlar](docs/kararlar.md), [son durum](docs/durum.md).

## Yerelde çalıştırma

Gerekenler: Node 22.12 ya da üstü bir 22 sürümü ve pnpm 12.

```bash
pnpm install
```

`.env.example` dosyasını `.env` adıyla kopyala. `BETTER_AUTH_SECRET` ve `SETUP_TOKEN` değerlerini dosyada yazan komutlarla üretip doldur, sonra:

```bash
pnpm dev
```

Site http://localhost:3000 adresinde açılır. İlk passkey için http://localhost:3000/kurulum sayfasına git ve `SETUP_TOKEN` değerini gir. `127.0.0.1` kullanma: passkey `localhost` adına bağlıdır.

Sayfayı dolu görmek için, veritabanı boşken bugüne örnek kayıtlar yaz ve sayfayı yenile:

```bash
pnpm sample
```

Örnek kayıtlar gerçeklerle karışmasın: gerçek kullanıma geçerken sunucuyu durdurup `data/` klasörünü sil ve passkey'i yeniden ekle.

| Komut | Ne yapar |
|---|---|
| `pnpm dev` | Sunucu (3001) ve Vite (3000). Tarayıcıda yalnızca 3000 kullanılır |
| `pnpm test` | Hızlı testler; ağ ve tarayıcı gerekmez |
| `pnpm test:browser` | Derler, gerçek Chrome'da sanal passkey ile dener. Ağ ve kurulu Chrome gerekir |
| `pnpm sample` | Boş veritabanına örnek yiyecekler ve dolu bir gün yazar; dolu veritabanına dokunmaz |
| `pnpm shots` | Derler, örnek veriyle doldurulmuş sayfanın telefon görüntülerini [docs/ekran](docs/ekran) altına yazar. Kurulu Chrome gerekir |
| `pnpm typecheck` | Sunucu ve site tip denetimi |
| `pnpm build`, `pnpm start` | Yayındaki hali. `start` ortam değişkenlerini kabuktan alır, `.env` okumaz |
| `pnpm db:generate <ad>` | Better Auth şemasını yeniden üretir ve `drizzle/` altına göç yazar |

Göçler sunucu açılırken kendiliğinden çalışır.

## Railway'e yayın

Yapı tanımı kökteki `Dockerfile`'dır, Railway onu kendisi bulur. Geri kalanlar panelden bir kez ayarlanır.

1. **Servis:** Proje oluştur ve bu depoyu bağla. Eksik değişken yüzünden ilk yayının hata vermesi normal.
2. **Volume:** Servise bir volume ekle, bağlama yolu `/data`. Volume yoksa sunucu bilerek açılmaz, çünkü veriler her yayında silinirdi.
3. **Alan adı:** Settings > Networking altından alan adını belirle. Passkey ve Claude bağlantısı bu adrese bağlıdır; sonradan değişirse ikisi de yeniden kurulur.
4. **Değişkenler:**

   | Ad | Değer |
   |---|---|
   | `APP_URL` | `https://` ile başlayan site adresi, sonunda `/` yok |
   | `DATABASE_PATH` | `/data/app.db` |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32` çıktısı |
   | `SETUP_TOKEN` | `openssl rand -hex 32` çıktısı (geçici) |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `10`. Yayın sırasında süren isteklerin bitmesine izin verir |

5. **Ayarlar:** Healthcheck Path `/health`. Serverless kapalı kalsın: uyuyan servis Claude'un 10 saniyelik süre sınırını aşabilir.
6. **Yayınla**, sonra `https://<adres>/kurulum` sayfasında passkey'i ekle.
7. **`SETUP_TOKEN` değişkenini sil.** Silinince passkey kaydı tamamen kapanır.
8. **Yedek:** Volume'un Backups bölümünden günlük yedeği aç; varsayılan olarak kapalıdır.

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
