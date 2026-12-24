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
| `pnpm prova` | Yayının provası: imajı derler, ayrı bir Postgres ile yayındaki ayarlarla dener. Docker gerekir, iki dakika kadar sürer; testlerle aynı anda koşma. `pnpm prova 3 6` yalnızca o denemeleri koşar. Yalnızca kendi açtığı, adı `follow-prova-` ile başlayan kapları ve imajları kaldırır |
| `pnpm kalabalik` | Kalabalıkta hız: yerel Postgres'te ayrı bir veritabanını 500 hesap ve yarım milyon kayıtla doldurur, sayfaları ve araçları ölçer, sonunda siler. Bir buçuk dakika sürer, 1,5 GB geçici yer ister; testlerle aynı anda koşma |
| `pnpm parola <e-posta>` | Yereldeki bir hesap için yeni parola bağlantısı yazar. Yayındaki karşılığı [aşağıda](#parolasını-unutan-kişi) |
| `pnpm silinenler` | Yedekten dönen veritabanında, sonradan silinmiş hesapları bulur. Yalnızca [geri yüklemede](#yedek-ve-geri-yükleme) kullanılır |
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
8. **Herkese açmadan önce:** https://console.cloud.google.com/auth/audience sayfasında durum "Testing" görünür. Bu üç izinle o durumda da herkes girebilir; yine de herkese açarken **Publish app** ile "In production" yap. Google orada ana sayfa ve gizlilik metni adresi ister ([Branding sayfası](https://console.cloud.google.com/auth/branding)): ikisi de sitenin kendi adresleridir, `/` ve `/gizlilik`. Uygulamanın adı Google'ın hesap seçme sayfasında ancak Google'ın onayından sonra görünür, o zamana kadar sitenin adresi yazar.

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
   | `DATABASE_URL` | Postgres servisinin aynı adlı değişkenine başvuru: `${{Postgres.DATABASE_URL}}`. Railway'in şifreli iç ağından geçer; dışarıya açık `DATABASE_PUBLIC_URL`'i yazma |
   | `BETTER_AUTH_SECRET` | `openssl rand -base64 32` çıktısı |
   | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | [Google'daki](#google-ile-girişi-açmak) "Yayın" istemcisinin iki değeri |
   | `CONTROLLER_NAME`, `CONTACT_EMAIL` | Veriyi işleyen kişinin ya da şirketin adı ve iletişim adresi. `/gizlilik` sayfasında herkese görünür; eksikse sunucu açılmaz |
   | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `15`. Yayın sırasında süren isteklerin bitmesine izin verir |

5. **Ayarlar:** Healthcheck Path `/health`; veritabanına ulaşılamıyorsa hata verir. Serverless kapalı kalsın: uyuyan servis Claude'un 10 saniyelik süre sınırını aşabilir.
6. **Yayınla.**
7. **Yedek:** Postgres servisinde Backups bölümünü aç, **Enable PITR** düğmesine bas; veritabanı bir kez yeniden başlar. İlk tam yedek alınmadan gerçek kayıt girilmesin. Ayrıntısı [aşağıda](#yedek-ve-geri-yükleme).

### Yedek ve geri yükleme

Yedeği Railway alır, sitenin kendi yedek kodu yoktur. [Ana geri dönme](https://docs.railway.com/volumes/point-in-time-recovery) (PITR) açıkken değişiklikler sürekli arşivlenir, haftada bir tam yedek alınır ve son dört tam yedek durur: yaklaşık son dört haftanın herhangi bir anına dönülebilir. `/gizlilik` sayfası silinen verinin yedeklerden en geç 35 günde gittiğini söyler; saklama süresini uzatma, elle alınmış kopyayı da bundan uzun tutma.

**Ne zaman yapılır:** Yalnızca veritabanı bozulduğunda ya da veri topluca silindiğinde. Seçilen andan sonra yazılan her şey kaybolur. Site hatalı bir yayın yüzünden çalışmıyorsa yedeğe dönme, önceki yayına dön. Tek kişinin sildiği kayıt için de yapılmaz, o kaydı Claude'dan geri getirir.

1. **Yazmayı durdur:** Site servisinin çalışan yayınını kaldır (Deployments, yayının menüsü, **Remove**). Geri yükleme sürerken yazılanlar kaybolmasın, hesabını silen de olmasın. Postgres'i kapatma.
2. **Geri yükle:** Postgres servisinde Backups bölümünde bozulmadan hemen önceki anı seç, **Restore to this moment** düğmesine bas. O anı saat dilimiyle not et. Railway `Postgres-restored-…` adlı **yeni** bir servis açar; eskisine dokunmaz.
3. **Silinmiş hesapları yeniden sil:** Yedek, o andan sonra hesabını silmiş kişileri de geri getirir. Siteyi açmadan önce bu bilgisayarda çalıştır:

   - İki Postgres servisinde de Settings > Networking altından **Public Access**'i aç; `DATABASE_PUBLIC_URL` değişkeni o zaman oluşur. İş bitince kapat.
   - Bağlantı internetten geçer, şifreli olmalı. Railway'in Postgres'i sertifikasını kendi imzalar; bu bilgisayar onu ancak kökünü tanırsa kabul eder. İki serviste de `/var/lib/postgresql/data/certs/root.crt` dosyasının içeriğini (gizli değildir) `eski.crt` ve `yeni.crt` diye kaydet, adreslerin sonuna `?uselibpqcompat=true&sslmode=verify-ca&sslrootcert=/tam/yol/eski.crt` ekle. Sertifika denetimini kapatan `sslmode=no-verify` kullanma.
   - Adresler parola taşır: aşağıdaki gibi sorulunca yapıştır, komutun içine yazma.

   ```bash
   read -rsp "Eski adres: " ESKI_DATABASE_URL; export ESKI_DATABASE_URL
   ```

   ```bash
   read -rsp "Yeni adres: " YENI_DATABASE_URL; export YENI_DATABASE_URL
   ```

   ```bash
   pnpm silinenler --an 2026-12-24T10:00:00Z
   ```

   `--an` geri yüklediğin andır. Komut yalnızca listeler. Sayı beklediğin gibiyse aynı komutu sonuna `--sil <sayı>` ekleyerek çalıştır; yalnızca listelenen hesapları, yalnızca yeni veritabanından siler. Eski veritabanı artık açılmıyorsa kimin hesabını sildiği bilinemez: hesabı geri gelen kişi onu Hesap'tan yeniden siler.
4. **Siteyi yeni veritabanına çevir:** Site servisinin `DATABASE_URL` değişkeninde servis adını değiştir: `${{Postgres.DATABASE_URL}}` yerine `${{Postgres-restored-….DATABASE_URL}}`. Öteki değişkenler aynı kalır; `BETTER_AUTH_SECRET` değişirse herkesin oturumu ve Claude bağlantısı kopar. Yayınla.
5. **Denetle:** `/health` 200 veriyor. Kendi hesabınla giriliyor, seçtiğin andan önceki son kayıtlar yerinde. Claude'dan bir soru sorulabiliyor. Günlükte `"status":500` satırı yok. 3. adımdaki komut 0 yazıyor.
6. **Haber ver:** O andan sonra yazılmış kayıtların yeniden girilmesi gerekir. O arada kesilmiş Claude bağlantıları ve değiştirilmiş hedefler de eski haline dönmüştür.
7. **Yeni veritabanının yedeğini aç:** Kendiliğinden açılmaz. Yeni Postgres servisinde **Enable PITR**.
8. **Eskisini sil:** Her şeyin yerinde olduğundan emin olunca, en geç bir ay içinde eski Postgres servisini ve onun yedek deposunu (`Postgres-PITR`) sil. İçlerinde silinmiş hesapların verisi durur.

### Claude'a bağlama

https://claude.ai/customize/connectors sayfasını aç ve özel bağlayıcı (custom connector) ekle. Adres: `https://<adres>/mcp`. İstemci kimliği ve gizli anahtar alanları boş kalır. Açılan sayfada Google ile giriş yap, adresin `claude.ai` olduğunu görüp izin ver.

### Hesaplar ve sınırlar

Herkes Hesap sayfasından bütün verisini tek dosya olarak indirebilir ve hesabını kalıcı olarak silebilir. Bir kişinin hızı ve kayıt sayısı sınırlıdır; sınırı aşan ötekileri yavaşlatmaz. Hız sınırları `src/server/http/limits.ts`, kayıt ve yiyecek tavanı `src/server/services/capacity.ts` içindedir. Aynı isteğin iki kez yazılmaması için tutulan kayıtlar 30 gün sonra silinir.

### Parolasını unutan kişi

Site e-posta yollamaz. Giriş sayfası, parolasını unutan kişiye `CONTACT_EMAIL` adresine yazmasını söyler; gerisini sen yaparsın. Yanlış kişiye yollanan bağlantı hesabı ona verir, bu yüzden sıra önemlidir:

1. **Kim yazmış, bak.** İleti, hesabın kendi adresinden gelmiş olmalı. Başka bir adresten yazıp "hesabım şu" diyene bağlantı verme. Gönderen adresi taklit edilebilir: doğru görünmesi tek başına yetmez, asıl güvence 3. adımdır.
2. **Bağlantıyı al.** Bu bilgisayarda [Railway'in komut satırı aracı](https://docs.railway.com/cli) kurulu, `railway login` ile girilmiş ve proje klasöründe `railway link` ile site servisi (Postgres değil) seçilmiş olmalı. İlk `railway ssh` bir SSH anahtarı kaydetmeyi önerir. Sonundaki adresi kişininkiyle değiştir:

   ```bash
   railway ssh -- node /app/dist/server/new-password-link.js kisi@example.com
   ```

   Komut sunucunun içinde çalışır ve veritabanı adresini servisin kendi değişkeninden okur. Bağlantı **bir kez** ve **24 saat** geçer; yeniden çalıştırırsan önceki bağlantı geçmez olur. "Bu e-postayla bir hesap yok" derse yazım hatası olabilir; kişiye hesabı hangi adresle açtığını sor.
3. **Yeni bir iletiyle yolla.** Alıcıya, komuta yazdığın kayıtlı adresi elinle yaz. Gelen iletiye **yanıtla** deme: yanıt adresi başka biri olabilir. Bağlantıyı başka yere yazma, bitince uçbirimden de sil.

Kişi bağlantıyı açıp yeni parolasını yazar ve girmiş olur. Öteki cihazlardaki oturumları ve Claude'un bağlantısı kapanır; Claude'u yeniden bağlaması gerekir. Kayıtlarına bir şey olmaz.

### Günlükler

Her istek tek satır JSON'dur. `"event":"mcp"` satırları hangi istemcinin hangi protokol sürümüyle hangi aracı çağırdığını gösterir. Araç girdileri, sorgu bölümleri ve belirteçler yazılmaz.

### Yayından sonra bakılacaklar

- **Birbirini tanımayan kişiler aynı anda "Kısa sürede çok fazla deneme oldu" görüyorsa** Railway'den `x-real-ip` başlığı gelmiyor demektir. Giriş sınırı o zaman herkesi tek adres sayar.
- **claude.ai bağlanamıyorsa** önce `"event":"http"` satırlarında 404 alan `/.well-known` isteklerine bak. Yetkilendirme sunucusu metadata'sı yalnızca `/.well-known/oauth-authorization-server/api/auth` adresindedir, kökteki `/.well-known/oauth-authorization-server` 404 döner.
- **Aynı durumda `"event":"oauth_client_rejected"` satırı varsa** istemci belgesi `claude.ai` dışında bir alan adından gelmiştir. Alan adı satırda yazar; izin verilen adres `src/server/auth/client-origin.ts` içindedir.
