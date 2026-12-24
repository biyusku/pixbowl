# Beslenme Takibi

Beslenme takip sistemi: site, REST API ve Claude'un kullandığı uzak MCP sunucusu. Hepsi tek Node servisi, veriler PostgreSQL'de ve her satırın bir sahibi var. İsteyen Google ile girip kendi hesabını açar.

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

`.env.example` dosyasını `.env` adıyla kopyala. `BETTER_AUTH_SECRET` değerini dosyada yazan komutla üretip doldur; `DATABASE_URL` hazırdır. `GOOGLE_CLIENT_ID` ve `GOOGLE_CLIENT_SECRET` [aşağıdaki adımlarla](#google-ile-girişi-açmak) alınır; henüz yoksa ikisine de `yok` yaz, siteye örnek hesapla girersin. Sonra:

```bash
pnpm dev
```

Tablolar ve besin listesi sunucu ilk açılırken kurulur. Site http://localhost:3000 adresinde açılır. `127.0.0.1` kullanma: giriş `localhost` adına bağlıdır.

Siteyi Google olmadan ve dolu görmek için, sunucu açıkken ikinci bir uçbirimde:

```bash
pnpm sample
```

Komut "Örnek Hesap" adlı bir hesap açar, bugüne kayıtlar yazar ve bir bağlantı verir; bağlantıyı tarayıcıda açınca o hesapla girersin. Başka hesapların kayıtlarına dokunmaz. Yeniden çalıştırınca yeni bağlantı verir, kayıtları çoğaltmaz.

İlk açılışı (rıza, profil, hedefler, Claude'u bağlamak) yeni bir kişi gibi görmek için:

```bash
pnpm sample yeni
```

"Yeni Hesap" her çalıştırmada silinip sıfırdan açılır; "Örnek Hesap" ve öteki hesaplar yerinde kalır.

Yereldeki her şeyi silip baştan başlamak için sunucuyu durdur ve veritabanını sıfırla. Bu komut yereldeki **bütün** hesapları ve kayıtları siler:

```bash
docker compose down --volumes
```

| Komut | Ne yapar |
|---|---|
| `pnpm dev` | Sunucu (3001) ve Vite (3000). Tarayıcıda yalnızca 3000 kullanılır |
| `pnpm test` | Hızlı testler. Yukarıdaki veritabanı sunucusu açık olmalı; testler orada kendi veritabanlarını açar, seninkine dokunmaz |
| `pnpm test:browser` | Derler, gerçek Chrome'da sahte bir Google ile dener. Ağ, veritabanı sunucusu ve kurulu Chrome gerekir |
| `pnpm sample` | Dolu bir örnek hesap açar ve ona giren tek kullanımlık bir bağlantı yazar. `pnpm sample yeni` ilk açılışı bekleyen boş bir hesap verir. Yalnızca yerelde çalışır |
| `pnpm shots` | Derler, örnek veriyle doldurulmuş sayfaların görüntülerini [docs/ekran](docs/ekran) altına yazar. Ağ, veritabanı sunucusu ve kurulu Chrome gerekir |
| `pnpm typecheck` | Sunucu ve site tip denetimi, beklenmesi unutulmuş işlem (Promise) denetimi |
| `pnpm build`, `pnpm start` | Yayındaki hali. `start` ortam değişkenlerini kabuktan alır, `.env` okumaz |
| `pnpm db:generate <ad>` | Better Auth şemasını yeniden üretir ve `drizzle/` altına göç yazar |

Göçler sunucu açılırken kendiliğinden çalışır. Bellek azsa testleri sınırlı koş: `pnpm test --maxWorkers=2`; iki test paketini aynı anda koşma. Testler başka bir sunucuda koşacaksa adresi `TEST_DATABASE_URL` ile verilir.

## Google ile girişi açmak

"Google ile devam et" düğmesi, Google'da açılan ücretsiz bir "istemci" ile çalışır. Bir kez yapılır; sonunda iki değer alırsın: **Client ID** ve **Client secret**. İkincisi parola gibidir: yalnızca `.env` dosyana ve Railway'in değişkenlerine yaz; sohbete, e-postaya ya da GitHub'a koyma.

Yerel ve yayın için **iki ayrı istemci** aç. Biri sızarsa ötekini etkilemez. Google'ın sayfaları tarayıcının diline göre Türkçe de çıkabilir; düğmelerin yeri aynıdır. Aşağıdaki sayfaların hepsi soldaki menüde **Google Auth Platform** altındadır.

1. **Proje:** https://console.cloud.google.com/projectcreate adresini aç, kendi Google hesabınla gir. **Project name** kutusuna `Beslenme Takibi` yaz, **Create** düğmesine bas. Kart bilgisi istenmez; ücretsiz deneme önerilirse geç.
2. **Uygulamanın bilgileri:** https://console.cloud.google.com/auth/overview adresini aç. Sayfanın en üstünde az önce açtığın projenin adı yazmalı; başkası yazıyorsa ona basıp değiştir. **Get started** düğmesine bas ve sırayla doldur:
   - **App name:** `Beslenme Takibi`. **User support email:** kendi adresin.
   - **Audience:** **External**. "Personal" seçme: o seçimde yalnızca sen girebilirsin ve sonradan değiştirilemez.
   - **Contact information:** kendi adresin. Koşulları kabul edip **Create** düğmesine bas.
3. **İzinler:** https://console.cloud.google.com/auth/scopes adresinde **Add or remove scopes** düğmesine bas, yalnızca şu üçünü işaretle ve kaydet (**Update**, sonra sayfadaki **Save**): `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Başkasını ekleme; bu üçü Google'ın incelemesini gerektirmez.
4. **İstemci:** https://console.cloud.google.com/auth/clients adresinde **Create client** düğmesine bas.
   - **Application type:** **Web application**.
   - **Name:** `Yerel` ya da `Yayın`. Yalnızca sen görürsün.
   - **Authorized JavaScript origins:** boş bırak.
   - **Authorized redirect URIs:** **Add URI** düğmesine bas ve adresi harfi harfine yaz:

     | Nerede | Adres |
     |---|---|
     | Yerel | `http://localhost:3000/api/auth/callback/google` |
     | Yayın | `https://<site adresin>/api/auth/callback/google` |

   - **Create** düğmesine bas.
5. **İki değeri al:** Açılan pencerede Client ID ve Client secret görünür. **Secret yalnızca bu pencerede görünür**, kapatmadan kopyala. Kaybedersen aynı istemcinin sayfasından yenisini üretirsin.
6. **Yerine yaz:** Yerel istemcininkileri `.env` dosyasında `GOOGLE_CLIENT_ID=` ve `GOOGLE_CLIENT_SECRET=` satırlarının sonuna, yayınınkileri Railway'de aynı adlı değişkenlere. Sunucuyu yeniden başlat.
7. **Dene:** Siteyi aç, "Google ile devam et" düğmesine bas, hesabını seç. Bugün sayfası açılmalı.
8. **Herkese açmadan önce:** https://console.cloud.google.com/auth/audience sayfasında durum "Testing" görünür. Bu üç izinle o durumda da herkes girebilir; yine de herkese açarken **Publish app** ile "In production" yap. Google orada ana sayfa ve gizlilik metni adresi ister ([Branding sayfası](https://console.cloud.google.com/auth/branding)); gizlilik metni sonraki parçada yazılacak. Uygulamanın adı Google'ın hesap seçme sayfasında ancak Google'ın onayından sonra görünür, o zamana kadar sitenin adresi yazar.

| Google'da görünen | Nedeni |
|---|---|
| `Error 400: redirect_uri_mismatch` | 4. adımdaki adres sitenin adresiyle aynı değil. `http`/`https`, bağlantı noktası ya da sondaki `/` farklı olabilir. Düzelttikten sonra geçerli olması birkaç dakika, bazen birkaç saat sürer |
| `Error 401: invalid_client` | Client ID yanlış kopyalanmış |
| Google'da hesap seçiliyor, sitede "Giriş tamamlanamadı" çıkıyor | Client secret yanlış ya da öteki istemcinin |

## Railway'e yayın

Yapı tanımı kökteki `Dockerfile`'dır, Railway onu kendisi bulur. Geri kalanlar panelden bir kez ayarlanır.

1. **Servis:** Proje oluştur ve bu depoyu bağla. Eksik değişken yüzünden ilk yayının hata vermesi normal.
2. **Veritabanı:** Projeye PostgreSQL 18 ekle. Sunucu tabloları açılışta kendisi kurar.
3. **Alan adı:** Settings > Networking altından alan adını belirle. Google ile giriş ve Claude bağlantısı bu adrese bağlıdır; sonradan değişirse ikisi de yeniden kurulur.
4. **Değişkenler:**

   | Ad | Değer |
   |---|---|
   | `APP_URL` | `https://` ile başlayan site adresi, sonunda `/` yok |
   | `DATABASE_URL` | Postgres servisinin aynı adlı değişkenine başvuru: `${{Postgres.DATABASE_URL}}` |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32` çıktısı |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | [Google'daki](#google-ile-girişi-açmak) "Yayın" istemcisinin iki değeri |
   | `CONTROLLER_NAME`, `CONTACT_EMAIL` | Veriyi işleyen kişinin ya da şirketin adı ve iletişim adresi. `/gizlilik` sayfasında herkese görünür; eksikse sunucu açılmaz |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15`. Yayın sırasında süren isteklerin bitmesine izin verir |

5. **Ayarlar:** Healthcheck Path `/health`; veritabanına ulaşılamıyorsa hata verir. Serverless kapalı kalsın: uyuyan servis Claude'un 10 saniyelik süre sınırını aşabilir.
6. **Yayınla.**
7. **Yedek:** Railway'in kendi yedeği yalnızca Pro planında açılır (Postgres servisi, Backups bölümü). Pro yoksa bugün yedek yoktur; veritabanının günlük kopyası [yayın parçasında](docs/kararlar.md#parça-planı) kurulacak. Gerçek kayıt girmeden önce biri hazır olmalı.

### Claude'a bağlama

https://claude.ai/customize/connectors sayfasını aç ve özel bağlayıcı (custom connector) ekle. Adres: `https://<adres>/mcp`. İstemci kimliği ve gizli anahtar alanları boş kalır. Açılan sayfada Google ile giriş yap, adresin `claude.ai` olduğunu görüp izin ver.

### Hesaplar ve sınırlar

Herkes Hesap sayfasından bütün verisini tek dosya olarak indirebilir ve hesabını kalıcı olarak silebilir. Bir kişinin hızı ve kayıt sayısı sınırlıdır; sınırı aşan ötekileri yavaşlatmaz. Hız sınırları `src/server/http/limits.ts`, kayıt ve yiyecek tavanı `src/server/services/capacity.ts` içindedir. Aynı isteğin iki kez yazılmaması için tutulan kayıtlar 30 gün sonra silinir.

### Günlükler

Her istek tek satır JSON'dur. `"event":"mcp"` satırları hangi istemcinin hangi protokol sürümüyle hangi aracı çağırdığını gösterir. Araç girdileri, sorgu bölümleri ve belirteçler yazılmaz.

### Yayından sonra bakılacaklar

- **Birbirini tanımayan kişiler aynı anda "Kısa sürede çok fazla deneme oldu" görüyorsa** Railway'den `x-real-ip` başlığı gelmiyor demektir. Giriş sınırı o zaman herkesi tek adres sayar.
- **claude.ai bağlanamıyorsa** önce `"event":"http"` satırlarında 404 alan `/.well-known` isteklerine bak. Yetkilendirme sunucusu metadata'sı yalnızca `/.well-known/oauth-authorization-server/api/auth` adresindedir, kökteki `/.well-known/oauth-authorization-server` 404 döner.
- **Aynı durumda `"event":"oauth_client_rejected"` satırı varsa** istemci belgesi `claude.ai` dışında bir alan adından gelmiştir. Alan adı satırda yazar; izin verilen adres `src/server/auth/client-origin.ts` içindedir.
