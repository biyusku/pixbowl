# Claude'un gördüğü araçlar

Bu dosyayı `tests/tools/catalog.test.ts` üretir, elle düzenlenmez. Metinler kodda değişince yenilemek için:
`pnpm vitest run tests/tools/catalog.test.ts -u`.

## Sunucu talimatı

Kullanıcının kişisel beslenme günlüğü: yenenleri kaydeder, günlük hedeflerle karşılaştırır. Toplam, oran ve öneri hesabını sunucu yapar.

- Yemek kaydı: search_foods, bulunursa food_id ile, bulunmazsa serbest kayıtla log_entries.
- Bugünün tarihi, gün sınırı ve besinlerin birimleri: get_meta.
- Durum soruları: get_summary. Tek tek kayıtlar: list_entries.
- Bilinmeyen değer 0 yazılmaz, boş bırakılır. Olmadığı bilinen değer ise 0 yazılır (sade kahvede protein, takviyede kalori ve makrolar); yoksa günün toplamı eksik görünür. Yanıtlarda null ve no_data "bilinmiyor" demektir.

## get_meta

**Sistem bilgisi** · yalnızca okur

Saat dilimini, günün başladığı saati, sunucuya göre bugünün tarihini ve takip edilen besinleri birimleriyle verir. Besin miktarları her yerde buradaki anahtar ve birimle yazılır. Tarih içeren bir işlemden önce çağır: gece yarısı ile gün sınırı arasındaki saatler önceki güne aittir.

Girdisi yok.

## search_foods

**Yiyecek ara** · yalnızca okur

Kullanıcının kişisel yiyecek kütüphanesinde arar. Yenen bir şeyi kaydetmeden önce çağrılır: yiyecek buradaysa log_entries'e food_id olarak id ve gram vermek yeter.

Büyük-küçük harf, Türkçe karakter ve ek farkı aranırken önemsizdir; aranan bütün sözcükler adda, eş adlarda ya da markada geçmelidir. Sıra: adı tam eşleşen, sonra son ve sık kayda girenler, sonra alfabetik. Boş liste hata değildir, yiyecek kütüphanede yok demektir: daha kısa bir adla aranabilir, upsert_foods ile eklenebilir ya da serbest kayıt girilir.

macros_per_100g yenebilir 100 gramın değerleridir; null bilinmiyor demektir. include_nutrients: true verilirse yerine nutrients_per_100g gelir: bilinen bütün besinler, listede olmayan bilinmiyor.
edible_ratio yoksa kabuklu tartım (with_shell) bu yiyecekte kullanılamaz. Öteki boş alanlar da yazılmaz.
next_offset null değilse devamı vardır, offset olarak verilir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `query` | metin |  | Ad, eş ad ya da marka; parçası da yeter. Verilmezse hepsi |
| `limit` | tam sayı |  |  |
| `offset` | tam sayı |  |  |
| `include_nutrients` | true / false |  | Makrolar yerine bütün besinler |

## upsert_foods

**Yiyecek ekle, düzelt ya da çıkar** · yazar, var olanı değiştirebilir

Kişisel kütüphaneye yiyecek ekler, var olanı düzeltir ya da çıkarır. Tek çağrıda 1-50 yiyecek; biri geçersizse hiçbiri yazılmaz. Takviye ve sık yenen öğün de yiyecektir: tableti ya da öğünü 1 porsiyondur.

Sormadan eklenir, kullanıcıya tek cümleyle söylenir: log_entries yanıtında save_to_library geldiğinde; etiketi okunmuş paketli ürün ilk kez kaydedildiğinde; kullanıcı "bunu sık yiyorum", "her zamanki" gibi bir şey söylediğinde. Bir kez yenen ev yemeği eklenmez.

- id yoksa yeni yiyecektir. Önce search_foods ile bakılır. Değerleri üç yoldan tam biriyle gelir:
  - nutrients_per_100g: etiket 100 gramı yazıyorsa. name ve source gerekir.
  - nutrients_per_portion: etiket porsiyonu ya da tableti yazıyorsa. name, source ve default_portion_g (tabletin gramı) gerekir; çevirmeyi sunucu yapar.
  - from_entries: yenmiş bir şey saklanacaksa kayıtlarının kimlikleri. Bir porsiyonu o kayıtların toplamıdır. Tek kayıtta adı kayıttan gelir, birkaç kayıtta name gerekir. Gramı bilinmeyen kayıt varsa default_portion_g gerekir, tahmini olabilir.
- id varsa yalnızca verilen alanlar değişir. Besinlerde de yalnızca verilenler değişir, null "bilinmiyor" yapar. aliases bütün olarak yenisiyle değişir. Eski kayıtlar etkilenmez.
- removed: true kütüphaneden çıkarır, eski kayıtlar durur; false geri getirir.

Birimler get_meta'dadır. Bilinmeyen besin yazılmaz, olmadığı bilinen 0 yazılır (takviyede kalori ve makrolar).
edible_ratio kabuklu, çekirdekli ya da kemikli tartılan yiyecekte yenen paydır; bilinmiyorsa verilmez.

Yanıt: her yiyeceğin kısa satırı, bir porsiyonunun (porsiyon yoksa 100 gramının) makroları ve bu çağrıda verilen besinler. incomplete_nutrients, kayıtların hepsinde bilinmediği için bilinmiyor kalan besinlerdir. warnings hata değildir, yazma yapılmıştır; duplicate_food aynı ad ve markayla başka bir yiyeceğin kimliğini söyler ve kullanıcıya iletilir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı |
| `foods` | liste | evet |  |
| `foods[].id` | tam sayı |  | Düzeltilecek yiyecek. Verilmezse yeni eklenir |
| `foods[].name` | metin |  |  |
| `foods[].brand` | metin, null olabilir |  |  |
| `foods[].aliases` | liste |  | Aramada adla birlikte bakılan başka adlar |
| `foods[].edible_ratio` | sayı, null olabilir |  | Kabuklu tartılınca yenen pay, örnek 0.70. Bilinmiyorsa null |
| `foods[].default_portion_g` | sayı, null olabilir |  | Bir porsiyonun yenen gramı |
| `foods[].source` | weighed / label / database / photo_estimate / general_estimate |  | Değerlerin kaynağı. weighed: tartıldı, label: etiketten, database: besin veritabanından (USDA, TürKomp), photo_estimate: fotoğraftan tahmin, general_estimate: genel bilgiden tahmin |
| `foods[].verified` | true / false |  | Değerler kullanıcı tarafından doğrulandı mı |
| `foods[].nutrients_per_100g` | anahtar-değer |  | 100 gram yenebilir kısım başına değerler |
| `foods[].nutrients_per_portion` | anahtar-değer |  | Bir porsiyonun değerleri; default_portion_g gerekir |
| `foods[].from_entries` | liste |  | Yalnızca yeni yiyecekte: toplamı bir porsiyon olacak kayıtların kimlikleri |
| `foods[].removed` | true / false |  | true kütüphaneden çıkarır, false geri getirir. Yalnızca id ile verilir |

## log_entries

**Kayıt ekle** · yazar, yalnızca ekler

Yenen ve içilenleri kaydeder. Tek çağrıda 1-100 kayıt; biri geçersizse hiçbiri yazılmaz.

Önce search_foods ile yiyecek kütüphanesine bakılır. Her kayıt iki biçimden biridir:
- Kütüphaneden: food_id ve grams ya da portions. Porsiyonun gramını sunucu bilir: "iki paket" için portions 2 yeter. Adı ve besinleri sunucu yazar; name ve nutrients verilmez.
- Serbest: name ve nutrients. Buradaki nutrients kaydın TOPLAMIDIR, 100 gramın değeri değildir: 100 gramı 200 kcal olan yiyecekten 150 g yendiyse energy 300 yazılır.

Bilinmeyen besin hiç yazılmaz. 0 "bu yiyecekte yok" demektir, "bilmiyorum" yerine yazılmaz. Olmadığı bilinen değer ise 0 yazılır: sade kahvede protein ve yağ, mineral tabletinde kalori ve makrolar. Yazılmazsa günün toplamı "eksik veri" görünür.
Besinler ve birimleri: energy kcal, protein g, carbs g, fat g, fiber g, vitamin_c mg, vitamin_a mcg RAE, vitamin_d mcg, vitamin_e mg, vitamin_b12 mcg, folate mcg, calcium mg, iron mg, magnesium mg, zinc mg, potassium mg, sodium mg, omega3_epa_dha mg, choline mg, vitamin_b6 mg, water ml, caffeine mg, added_sugar g, saturated_fat g.

Kabuğu, çekirdeği ya da kemiğiyle tartılan kütüphane yiyeceğinde grams_basis with_shell verilir; sunucu gramı yiyeceğin edible_ratio değeriyle çarpar. Kabuksuz tartıldıysa eaten.

Yanıt: kayıtların kimlikleri ve etkilenen günlerin kısa özeti (en çok son üç gün; kalanlar days_without_summary'dedir). Kısa özette makrolar ve aşılan üst sınırlar vardır, kalan besinler get_summary ile alınır. total null ise o besinin verisi hiçbir kayıtta yoktur; entries_with_data entry_count'tan küçükse toplam eksiktir. target yoksa hedef konmamıştır. remaining hedef eksi total'dir, hedef aşıldıysa eksi; toplam eksikse gerçek kalan daha azdır.
save_to_library: son 30 günün en az 3 ayrı gününde (days) serbest yazılmış, kütüphanede olmayan yiyecekler. Sormadan upsert_foods from_entries ile eklenir (entry_id), kullanıcıya tek cümleyle söylenir.
warnings hata değildir, kayıt yazılmıştır: kullanıcıya iletilir, değer yanlışsa update_entries ile düzeltilir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı |
| `entries` | liste | evet |  |
| `entries[].eaten_at` | zaman ya da gün | evet | Yenme zamanı, saat dilimiyle: 2026-12-19T13:30:00+03:00. Saat bilinmiyorsa yalnızca gün: 2026-12-19. Saatle gelen kaydın gününü sunucu bulur; gün başlangıcından (day_start) önce yenen önceki güne yazılır |
| `entries[].day` | gün |  | Kaydın yazılacağı gün. Yalnızca kullanıcı sunucunun bulacağından başka bir gün isterse verilir, her kayda yazılmaz; saat olduğu gibi kalır. Saatin takvim gününden en çok bir gün uzak olabilir |
| `entries[].meal` | breakfast / lunch / dinner / snack / supplement | evet |  |
| `entries[].food_id` | tam sayı, null olabilir |  | Kütüphanedeki yiyecek. Verilirse grams ya da portions gerekir, name ve nutrients verilmez |
| `entries[].grams` | sayı, null olabilir |  | Yenen gram; with_shell ise kabuğuyla tartılan gram |
| `entries[].portions` | sayı, null olabilir |  | grams yerine: yiyeceğin porsiyonundan (default_portion_g) kaç tane yendiği; 0.5 olabilir |
| `entries[].grams_basis` | eaten / with_shell, null olabilir |  | Neyin tartıldığı; verilmezse eaten. with_shell ise sunucu yenebilir oranla çarpar |
| `entries[].name` | metin, null olabilir |  | Yalnızca serbest kayıtta: nutrients ile birlikte |
| `entries[].nutrients` | anahtar-değer, null olabilir |  | Yalnızca serbest kayıtta: kaydın toplam değerleri (100 gram başına değil). Bilinmeyen yazılmaz |
| `entries[].quantity_text` | metin, null olabilir |  | Serbest metin miktar, örnek: "2 küçük paket" |
| `entries[].source` | weighed / label / database / photo_estimate / general_estimate | evet | Değerlerin kaynağı. weighed: tartıldı, label: etiketten, database: besin veritabanından (USDA, TürKomp), photo_estimate: fotoğraftan tahmin, general_estimate: genel bilgiden tahmin |
| `entries[].confidence` | low / medium / high | evet | Değerlere ne kadar güvenildiği. Tahmin edilen değerde low |
| `entries[].note` | metin, null olabilir |  |  |

## update_entries

**Kayıtları düzelt** · yazar, var olanı değiştirebilir

Var olan kayıtları düzeltir. Tek çağrıda 1-100 düzeltme, birkaç kayıt birlikte gönderilir; biri geçersizse hiçbiri yazılmaz. Her düzeltmede id ve yalnızca değişen alanlar verilir; id, log_entries yanıtından ya da list_entries'ten alınır.

- Kütüphane kaydında grams, portions ya da grams_basis değişince besinler yeni grama göre yeniden hesaplanır.
- Serbest kayıtta hesaplanmaz: gram değişiyorsa yeni toplamlar nutrients ile birlikte verilir.
- nutrients içinde yalnızca verilen besinler değişir; değerler yine kaydın toplamıdır, null "bilinmiyor" yapar.
- Kaydın yiyeceği değiştirilemez; kayıt silinip doğrusu yeniden girilir.

Yanıt: her kaydın kısa satırı, makroları ve bu çağrıda verilen besinlerin son hali; etkilenen günlerin log_entries'teki gibi kısa özeti.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı |
| `entries` | liste | evet |  |
| `entries[].id` | tam sayı | evet |  |
| `entries[].eaten_at` | zaman ya da gün |  | Yenme zamanı, saat dilimiyle: 2026-12-19T13:30:00+03:00. Saat bilinmiyorsa yalnızca gün: 2026-12-19. Saatle gelen kaydın gününü sunucu bulur; gün başlangıcından (day_start) önce yenen önceki güne yazılır |
| `entries[].day` | gün |  | Kaydın yazılacağı gün. Yalnızca kullanıcı sunucunun bulacağından başka bir gün isterse verilir, her kayda yazılmaz; saat olduğu gibi kalır. Saatin takvim gününden en çok bir gün uzak olabilir |
| `entries[].meal` | breakfast / lunch / dinner / snack / supplement |  |  |
| `entries[].name` | metin |  |  |
| `entries[].grams` | sayı |  | Yenen gram; with_shell ise kabuğuyla tartılan gram |
| `entries[].portions` | sayı |  | grams yerine: yiyeceğin porsiyonundan (default_portion_g) kaç tane yendiği; 0.5 olabilir |
| `entries[].grams_basis` | eaten / with_shell |  | Neyin tartıldığı |
| `entries[].nutrients` | anahtar-değer |  | Yalnızca verilen besinler değişir, null o değeri bilinmiyor yapar. grams ile gelirse yeni gramın değerleridir |
| `entries[].quantity_text` | metin, null olabilir |  | Serbest metin miktar, örnek: "2 küçük paket" |
| `entries[].source` | weighed / label / database / photo_estimate / general_estimate |  | Değerlerin kaynağı. weighed: tartıldı, label: etiketten, database: besin veritabanından (USDA, TürKomp), photo_estimate: fotoğraftan tahmin, general_estimate: genel bilgiden tahmin |
| `entries[].confidence` | low / medium / high |  | Değerlere ne kadar güvenildiği. Tahmin edilen değerde low |
| `entries[].note` | metin, null olabilir |  |  |

## delete_entry

**Kaydı sil** · yazar, var olanı değiştirebilir

Kaydı siler: özetlerden ve varsayılan listeden düşer. Kalıcı değildir, restore_entry aynı id ile geri getirir. Yanıt: silinen kayıt ve günün log_entries'teki gibi kısa özeti.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı |
| `id` | tam sayı | evet |  |

## restore_entry

**Silinen kaydı geri getir** · yazar, yalnızca ekler

Silinmiş kaydı geri getirir, özetlere yeniden girer. id bilinmiyorsa list_entries include_deleted: true ile bulunur. Yanıt: kayıt ve günün log_entries'teki gibi kısa özeti.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı |
| `id` | tam sayı | evet |  |

## list_entries

**Kayıtları listele** · yalnızca okur

Kayıtları en yeni gün başta listeler; tarih aralığı, öğün ve metinle süzülür. Kayıt kimliği bulmak ya da ne yendiğine bakmak içindir; toplamlar için get_summary kullanılır.

Her kayıtta macros vardır; null o kaydın değeri bilinmiyor demektir. include_nutrients: true verilirse macros yerine nutrients gelir: bilinen bütün besinler, listede olmayan bilinmiyor. Bunlar özetlerden ince yuvarlanır, hesap bunlardan yapılır. Boş alanlar yazılmaz.
include_deleted: true silinmişleri de getirir; onlarda deleted_at doludur ve restore_entry ile geri alınabilirler.
next_offset null değilse devamı vardır, offset olarak verilir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `date_from` | gün |  | İlk gün, dahil |
| `date_to` | gün |  | Son gün, dahil |
| `meal` | breakfast / lunch / dinner / snack / supplement |  |  |
| `query` | metin |  | Ad, miktar metni ya da notta aranır |
| `include_deleted` | true / false |  | Silinmiş kayıtlar da gelsin |
| `limit` | tam sayı |  |  |
| `offset` | tam sayı |  |  |
| `include_nutrients` | true / false |  | Makrolar yerine bütün besinler |

## get_summary

**Gün, hafta ya da ay özeti** · yalnızca okur

Bir günün, haftanın (pazartesiden pazara) ya da takvim ayının besin toplamlarını hedeflerle karşılaştırır. "Bugün ne durumdayım", "bu hafta ortalamam" gibi sorular için; tek tek kayıtlar list_entries'tedir.

- total: dönemin toplamı. daily_average: kayıtlı gün ortalaması (takvim günü değil, logged_days); yalnızca hafta ve ayda yazılır.
- entries_with_data entry_count'tan küçükse bazı kayıtlarda o besin bilinmiyordur, gerçek toplam daha yüksek olabilir.
- no_data: dönemde hiçbir kayıtta verisi olmayan besinler. Bilinmiyor demektir, sıfır değil.
- target günlük hedeftir; type min: ulaşılacak hedef, max: aşılmayacak üst sınır, around: yaklaşılacak değer (hedefin %90–110 arası tamam sayılır). Yoksa hedef konmamıştır. target_percent ve status günlük ortalamaya göredir. Durumlar: met: min hedefe ulaştı ya da around hedefin %90–110 arasında; low: min ya da around hedefin yarısının altında; over: max sınırı ya da around hedefin %110 üstü aşıldı; neutral: bunların hiçbiri.
- remaining: hedef eksi total, hedef aşıldıysa eksi; yalnızca günde yazılır. entries_with_data eksikse gerçek kalan daha azdır.
- Hedefler target_date gününden okunur; target.valid_from yazılıysa hedef dönem içinde o gün değişmiştir.
- low_confidence_energy: kalorinin düşük güvenli tahminlerden gelen kısmı.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `period` | day / week / month |  | day: gün, week: pazartesi başlayan hafta, month: takvim ayı |
| `date` | gün |  | Dönemin içindeki herhangi bir gün. Verilmezse bugün |
| `nutrient_keys` | liste |  | Yalnızca bu besinler, örnek: ["energy", "protein"]. Verilmezse hepsi |

## get_targets

**Günlük hedefler** · yalnızca okur

Verilen günde geçerli günlük hedefleri verir. type min: ulaşılacak hedef, max: aşılmayacak üst sınır, around: yaklaşılacak değer (hedefin %90–110 arası tamam sayılır); valid_from hedefin başladığı gündür. without_target hedefi olmayan besinlerdir. Yenenlerin hedefe oranı için get_summary kullanılır.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `date` | gün |  | Verilmezse bugün |

## set_targets

**Hedefleri değiştir** · yazar, var olanı değiştirebilir

Bir ya da birden çok günlük hedefi bir tarihten itibaren değiştirir; biri geçersizse hiçbiri yazılmaz. Verilmeyen besinlerin hedefi aynı kalır.

- amount günlük miktardır, besinin get_meta'daki biriminde. amount: null hedefi kaldırır (type yine verilir).
- type min: ulaşılacak hedef, max: aşılmayacak üst sınır, around: yaklaşılacak değer (hedefin %90–110 arası tamam sayılır). Kalori, karbonhidrat ve yağ çoğu zaman around, protein ve lif min, sodyum max'tır; kullanıcı başka türlü isterse onun dediği yazılır. Durumların anlamı: met: min hedefe ulaştı ya da around hedefin %90–110 arasında; low: min ya da around hedefin yarısının altında; over: max sınırı ya da around hedefin %110 üstü aşıldı; neutral: bunların hiçbiri.
- valid_from hedefin başladığı gündür, çoğu zaman bugün. Önceki günler eski hedefiyle kalır; geçmiş bir tarih verilirse o günden sonraki özetler de değişir. Aynı besin ve aynı tarih yeniden verilirse o hedef düzeltilir.
- Profilden hesaplanan kalori ve makro önerisi get_profile'dadır; kullanıcı onaylarsa buradan yazılır.

Yanıt: changed yazılanlar, targets bugün geçerli olan hedefler. İleri tarihli hedef targets'ta henüz görünmez.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı |
| `targets` | liste | evet |  |
| `targets[].nutrient_key` | metin | evet | Besinin get_meta'daki anahtarı, örnek: "protein" |
| `targets[].amount` | sayı, null olabilir | evet | Günlük miktar, besinin kendi biriminde. null hedefi kaldırır |
| `targets[].type` | min / max / around | evet | min: ulaşılacak hedef, max: aşılmayacak üst sınır, around: yaklaşılacak değer (hedefin %90–110 arası tamam sayılır) |
| `targets[].valid_from` | gün | evet | Hedefin geçerli olduğu ilk gün |

## get_profile

**Profil ve kalori önerisi** · yalnızca okur

Beden bilgilerini, saat ayarlarını, bunlardan hesaplanan günlük kalori ve makro önerisini ve öteki besinlerin yaşa ve cinsiyete göre resmî değerlerini verir.

suggestion sunucunun hesabıdır (Mifflin-St Jeor, hareket ve amaç katsayısı): energy kcal, ötekiler gram. Hedef olarak yazılmış değildir; geçerli hedefler get_targets'tadır, öneri kullanıcı onaylarsa set_targets ile yazılır: kalori, karbonhidrat ve yağ type around, protein type min.
reference_values: sağlıklı yetişkinin resmî günlük değerleri, set_targets'ın istediği biçimde; hamilelik ve emzirme için değildir. Bunlar da yazılmış hedef değildir. Kullanıcının get_targets'taki hedefi farklıysa onu kendisi koymuş olabilir, sormadan değiştirilmez.
missing_fields boş değilse ikisi de hesaplanamamıştır (null); eksik bilgiler kullanıcıdan alınıp update_profile ile yazılır, tahmin edilmez.
basis: yaş, bazal metabolizma, amaç uygulanmadan önceki günlük harcama (kcal) ve hesapta kullanılan amaç. Profilde lose, burada maintain ise kişinin kilosu boyuna göre düşüktür ve öneri kilo verdirmez.

Girdisi yok.

## update_profile

**Profili güncelle** · yazar, var olanı değiştirebilir

Beden bilgilerini ya da saat ayarlarını değiştirir; yalnızca verilen alanlar değişir, beden bilgileri null ile silinir. Yalnızca kullanıcının söylediği bilgiler yazılır. Hedefleri değiştirmez.

activity_level: sedentary düzenli hareket yok, light haftada 1–3 gün, moderate haftada 3–5 gün, active haftada 6–7 gün, very_active her gün ağır çalışma. goal: lose kilo vermek (günlük harcamanın %15 altı), maintain kiloyu korumak (günlük harcama kadar), gain kilo almak (günlük harcamanın %10 üstü).
day_start günün başladığı saattir: 04:00 ise gece 03:30'da yenen önceki güne yazılır. Bu ve time_zone değişince eski kayıtların günü değişmez.

Yanıt get_profile ile aynıdır, öneri yeni bilgilerle hesaplanır.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Bu yazma için üretilen benzersiz kimlik, örnek: UUID. Her yeni yazmada yenisi, aynı yazma yeniden denenirken aynısı |
| `birth_year` | tam sayı, null olabilir |  |  |
| `sex` | male / female, null olabilir |  |  |
| `height_cm` | sayı, null olabilir |  |  |
| `weight_kg` | sayı, null olabilir |  |  |
| `activity_level` | sedentary / light / moderate / active / very_active, null olabilir |  |  |
| `goal` | lose / maintain / gain, null olabilir |  |  |
| `time_zone` | metin |  | IANA adı, örnek: Europe/Istanbul |
| `day_start` | metin |  | Günün başladığı yerel saat, SS:DD |
