<p align="center">
  <img src="../src/web/public/share.png" width="720" alt="">
</p>

<h1 align="center">Pixbowl</h1>

<p align="center">Ne yediğini AI asistanına yaz. Kalorini, proteinini ve vitaminlerini gör.</p>

<p align="center">
  <a href="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml"><img src="https://github.com/biyusku/pixbowl/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-e8590c" alt="AGPL-3.0"></a>
</p>

<p align="center">
  <a href="../README.md"><img src="../docs/images/flags/gb.svg" width="21" height="14" alt=""> English</a>&nbsp;&nbsp;
  <a href="README.tr.md"><img src="../docs/images/flags/tr.svg" width="21" height="14" alt=""> Türkçe</a>&nbsp;&nbsp;
  <a href="README.es.md"><img src="../docs/images/flags/es.svg" width="21" height="14" alt=""> Español</a>&nbsp;&nbsp;
  <a href="README.pt-BR.md"><img src="../docs/images/flags/br.svg" width="21" height="14" alt=""> Português</a>&nbsp;&nbsp;
  <a href="README.fr.md"><img src="../docs/images/flags/fr.svg" width="21" height="14" alt=""> Français</a>&nbsp;&nbsp;
  <a href="README.de.md"><img src="../docs/images/flags/de.svg" width="21" height="14" alt=""> Deutsch</a>
</p>

<p align="center"><b><a href="https://pixbowl.com">pixbowl.com’u aç</a></b></p>

<p align="center">
  <img src="../docs/images/today.png" width="31%" alt="Bugün: kalori, makrolar, su ve dikkat çekenler">
  <img src="../docs/images/week.png" width="31%" alt="Hafta: günlük ortalama ve besinlerin ısı haritası">
  <img src="../docs/images/history.png" width="31%" alt="Geçmiş: ne değişti, kim değiştirdi">
</p>

Pixbowl, **Claude** ya da **ChatGPT** ile konuşarak doldurduğun ücretsiz ve açık kaynak bir beslenme günlüğüdür. Asistan değerleri hesaplar ve uzak bir [MCP](https://modelcontextprotocol.io) sunucusu üzerinden kaydeder. Site gününü, haftanı ve neyin eksik kaldığını gösterir.

> [!NOTE]
> Uygulamanın arayüzü şimdilik yalnızca Türkçe; görüntülerdeki yazılar İngilizceye çevrildi. İngilizce, İspanyolca, Portekizce, Fransızca ve Almanca planlanıyor.

## Özellikler

- **Konuşarak kaydet.** “İki yumurta, bir dilim ekmek ve çay” yeter. Barkod yok, yiyecek listelerinde aramak yok.
- **Yalnızca kalori değil, 24 besin.** Vitaminler, mineraller, lif ve sodyum; her biri kendi hedefinle karşılaştırılır. Verisi olmayan değer sıfır gösterilmez, eksik olduğu yazar.
- **Sana göre hedefler.** Yaşına, cinsiyetine, bedenine ve amacına göre hesaplanır. Hepsini değiştirebilirsin.
- **Sık yediklerini hatırlar.** Asistan sık yediğini kaydeder, sonraki sefer “bir porsiyon” demen yeter.
- **Su.** Sitede tek dokunuş, ya da söylemen yeter.
- **Denetleyebildiğin bir geçmiş.** Neyin ne zaman değiştiğini ve bunu senin mi, Claude’un mu, ChatGPT’nin mi yaptığını görürsün. Silinen kayıt geri getirilebilir.
- **Verin senindir.** Hepsini tek dosya olarak indir ya da hesabını kalıcı olarak sil.
- **Kendi sunucunda kolayca çalışır.** Bir Node servisi ve bir PostgreSQL veritabanı.

## Nasıl çalışır

1. [pixbowl.com](https://pixbowl.com) adresinde ya da kendi sunucunda hesap aç.
2. `https://pixbowl.com/mcp` adresini asistanına özel bağlayıcı olarak ekle. Claude’un ücretsiz hesabı yeter. ChatGPT’de bu seçenek her hesapta yok.
3. Ne yediğini söyle.

Değerlerin çoğu tahmindir, tıbbi tavsiye değildir.

## Bilgisayarında çalıştır

Node 22.12 ya da daha yeni bir 22 sürümü, pnpm 12 ve Docker gerekir.

```bash
git clone https://github.com/biyusku/pixbowl.git
cd pixbowl
pnpm install
docker compose up -d --wait
cp .env.example .env
openssl rand -base64 32
```

Son komutun çıktısını `.env` dosyasında `BETTER_AUTH_SECRET` değerine yaz, sonra:

```bash
pnpm dev
```

Site <http://localhost:3000> adresinde açılır. Örnek veriyle dolu görmek için sunucu açıkken ikinci bir uçbirimde `pnpm sample` çalıştır.

## Kendi sunucuna kur

PostgreSQL 18 dışında tek gereken kökteki `Dockerfile`’dır. Değişkenler, yedek ve parola yenileme dahil bütün adımlar [docs/deployment.tr.md](../docs/deployment.tr.md) dosyasında.

**Başkasına açmadan önce kendi aydınlatma metnini ve rıza cümlelerini yaz.** [`src/server/legal`](../src/server/legal) içindekiler şablondur.

## Kullanılanlar

[TypeScript](https://www.typescriptlang.org), [Hono](https://hono.dev), [Better Auth](https://better-auth.com), [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), [Drizzle](https://orm.drizzle.team), [PostgreSQL](https://www.postgresql.org), [React](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS](https://tailwindcss.com)

## Katkı

Hata bildirimi, fikir ve pull request’e açığız. [CONTRIBUTING.md](../CONTRIBUTING.md) ile başla. Güvenlik açıklarını [SECURITY.md](../SECURITY.md) dosyasındaki gibi özel olarak bildir.

## Lisans

© 2027 birusk. [GNU AGPL 3.0](../LICENSE) ile yayınlanır: kullanabilir, değiştirebilir ve kendi sunucunda çalıştırabilirsin. Değiştirdiğin sürümü başkalarına açarsan, onu kullananlara kaynak kodunu da aynı lisansla vermen gerekir.
