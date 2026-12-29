# Claude'un gördüğü araçlar

Bu dosyayı `tests/tools/catalog.test.ts` üretir, elle düzenlenmez. Metinler kodda değişince yenilemek için:
`pnpm vitest run tests/tools/catalog.test.ts -u`.

## Sunucu talimatı

Kullanıcının kişisel beslenme günlüğü: yenenleri kaydeder, günlük hedeflerle karşılaştırır. Toplam, oran ve öneri hesabını sunucu yapar.

- Yemek kaydı: search_foods, bulunursa food_id ile, bulunmazsa serbest kayıtla log_entries.
- İçme suyu yemek kaydı değildir, log_water ile yazılır.
- Tarih, gün sınırı ve birimler: get_meta. Durum soruları: get_summary. Tek tek kayıtlar: list_entries.
- Bilinmeyen besin yazılmaz. Olmadığı bilinen değer ise 0 yazılır. Yanıtlarda null ve no_data "bilinmiyor" demektir.

## get_meta

**Sistem bilgisi** · yalnızca okur

Saat dilimini, gün başlangıcını, bugünün tarihini ve takip edilen besinleri birimleriyle verir. Miktarlar her yerde bu anahtar ve birimle yazılır. Tarih içeren bir işlemden önce çağrılır: gece yarısı ile gün başlangıcı arasındaki saatler önceki güne aittir.

Girdisi yok.

## search_foods

**Yiyecek ara** · yalnızca okur

Kullanıcının yiyecek kütüphanesinde arar. Bir şey kaydedilmeden ya da kütüphaneye eklenmeden önce çağrılır; yiyecek buradaysa log_entries'e food_id ve miktarı yeter.

Harf büyüklüğü, Türkçe karakter ve ek farkı önemsizdir; aranan bütün sözcükler adda, eş adlarda ya da markada geçmelidir. Önce adı tam eşleşen, sonra son ve sık yenenler gelir. Boş liste "kütüphanede yok" demektir: daha kısa bir adla aranabilir ya da serbest kayıt girilir.

macros_per_100g yenebilir 100 gramın, macros_per_portion bir porsiyonun değerleridir; null olan ve nutrients_per_100g listesinde olmayan bilinmiyor demektir.
Boş alanlar yazılmaz; edible_ratio yoksa with_shell bu yiyecekte kullanılamaz. next_offset null değilse devamı vardır, offset olarak verilir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `query` | metin |  | Ad, eş ad ya da marka; parçası da yeter. Verilmezse hepsi |
| `limit` | tam sayı |  |  |
| `offset` | tam sayı |  |  |
| `include_nutrients` | true / false |  | Makrolar yerine bütün besinler |

## upsert_foods

**Yiyecek ekle, düzelt ya da çıkar** · yazar, var olanı değiştirebilir

Kütüphaneye 1-50 yiyecek ekler, var olanı düzeltir ya da çıkarır; biri geçersizse hiçbiri yazılmaz. Takviye ve sık yenen öğün de yiyecektir: tableti ya da öğünü 1 porsiyondur.

Sormadan ekle, kullanıcıya tek cümleyle söyle: log_entries save_to_library verdiğinde; etiketi okunmuş paketli ürün ilk kez kaydedildiğinde; kullanıcı "bunu sık yiyorum", "her zamanki" gibi bir şey söylediğinde. Bir kez yenen ev yemeği eklenmez.

- id yoksa yeni yiyecektir, önce search_foods ile bakılır. Değerleri üç yoldan tam biriyle gelir:
  - nutrients_per_100g: etiket 100 gramı yazıyorsa. name ve source gerekir.
  - nutrients_per_portion: etiket porsiyonu ya da tableti yazıyorsa. name, source ve default_portion_g gerekir; çevirmeyi sunucu yapar.
  - from_entries: yenmiş kayıtların toplamı bir porsiyon olur; toplam birden çok porsiyonsa ("2 paket") portions: 2 verilir. Birkaç kayıtta name, gramı bilinmeyen kayıtta bir porsiyonun default_portion_g'si (tahmini olabilir) gerekir.
- id varsa yalnızca verilen alan ve besinler değişir; null "bilinmiyor" yapar, aliases bütün olarak yenisiyle değişir. Eski kayıtlar etkilenmez.

Birimler get_meta'dadır. Bilinmeyen besin yazılmaz, olmadığı bilinen 0 yazılır.

Yanıtta incomplete_nutrients, kayıtların birinde bilinmediği için bilinmiyor kalan besinlerdir. warnings hata değildir, yazma yapılmıştır; duplicate_food aynı adlı başka bir yiyeceğin kimliğini söyler, kullanıcıya iletilir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `foods` | liste | evet |  |
| `foods[].id` | tam sayı |  | Düzeltilecek yiyecek. Verilmezse yeni eklenir |
| `foods[].name` | metin |  |  |
| `foods[].brand` | metin, null olabilir |  |  |
| `foods[].aliases` | liste |  | Aramada bakılan başka adlar |
| `foods[].edible_ratio` | sayı, null olabilir |  | Kabuğu, çekirdeği ya da kemiğiyle tartılınca yenen pay, örnek 0.70. Bilinmiyorsa verilmez |
| `foods[].default_portion_g` | sayı, null olabilir |  | Bir porsiyonun (tabletin) yenen gramı |
| `foods[].source` | weighed / label / database / photo_estimate / general_estimate |  | Değerlerin kaynağı, log_entries'teki gibi |
| `foods[].verified` | true / false |  | Değerleri kullanıcı doğruladı mı |
| `foods[].nutrients_per_100g` | anahtar-değer |  | Yenebilir 100 gramın değerleri |
| `foods[].nutrients_per_portion` | anahtar-değer |  | Bir porsiyonun değerleri |
| `foods[].from_entries` | liste |  | Yalnızca yeni yiyecekte: kayıtların kimlikleri |
| `foods[].portions` | sayı |  | Yalnızca from_entries ile: kayıtların toplamı kaç porsiyondu. Verilmezse 1 |
| `foods[].removed` | true / false |  | true kütüphaneden çıkarır, eski kayıtlar durur; false geri getirir. id ile verilir |

## log_entries

**Kayıt ekle** · yazar, yalnızca ekler

Yenen ve içilenleri kaydeder; içme suyu log_water'a yazılır. Tek çağrıda 1-100 kayıt; biri geçersizse hiçbiri yazılmaz. Önce search_foods ile kütüphaneye bakılır. Her kayıt iki biçimden biridir:
- Kütüphaneden: food_id ve grams ya da portions ("iki paket" için portions 2). Adı ve besinleri sunucu yazar.
- Serbest: name ve nutrients. Buradaki nutrients kaydın TOPLAMIDIR, 100 gramın değeri değildir: 100 gramı 200 kcal olan yiyecekten 150 g yendiyse energy 300 yazılır.

Bilinmeyen besin hiç yazılmaz. 0 "bu yiyecekte yok" demektir, "bilmiyorum" yerine yazılmaz. Olmadığı bilinen değer ise 0 yazılır: sade kahvede protein ve yağ, mineral tabletinde kalori ve makrolar. Yazılmazsa günün toplamı "eksik veri" görünür.
Besinler ve birimleri: energy kcal, protein g, carbs g, fat g, fiber g, vitamin_c mg, vitamin_a mcg RAE, vitamin_d mcg, vitamin_e mg, vitamin_b12 mcg, folate mcg, calcium mg, iron mg, magnesium mg, zinc mg, potassium mg, sodium mg, omega3_epa_dha mg, choline mg, vitamin_b6 mg, caffeine mg, added_sugar g, saturated_fat g.

Yanıt: etkilenen günlerin kısa özeti (en çok son üç gün), makrolar ve aşılan üst sınırlar; kalan besinler get_summary'dedir. total null ise o besinin verisi hiçbir kayıtta yoktur. remaining hedef eksi total'dir, hedef aşıldıysa eksi. entries_with_data entry_count'tan küçükse toplam eksiktir, gerçek kalan daha azdır. target yoksa hedef konmamıştır.
save_to_library: son 30 günün en az 3 ayrı gününde (days) yenmiş, kütüphanede olmayan serbest kayıtlar. Sormadan upsert_foods from_entries ile eklenir, kullanıcıya tek cümleyle söylenir.
warnings hata değildir, kayıt yazılmıştır: kullanıcıya iletilir, değer yanlışsa update_entries ile düzeltilir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `entries` | liste | evet |  |
| `entries[].eaten_at` | zaman ya da gün | evet | Yenme zamanı, saat dilimiyle: 2026-12-19T13:30:00+03:00. Saat bilinmiyorsa yalnızca gün: 2026-12-19. Günü sunucu bulur; gün başlangıcından (day_start) önce yenen önceki güne yazılır |
| `entries[].day` | gün |  | Yalnızca kullanıcı sunucunun bulacağından başka bir gün isterse verilir, her kayda yazılmaz. Saatin takvim gününden en çok bir gün uzak olabilir |
| `entries[].meal` | breakfast / lunch / dinner / snack / supplement | evet |  |
| `entries[].food_id` | tam sayı, null olabilir |  | Kütüphanedeki yiyecek; name ve nutrients ile birlikte verilmez |
| `entries[].grams` | sayı, null olabilir |  | Yenen gram; with_shell ise tartılan gram |
| `entries[].portions` | sayı, null olabilir |  | grams yerine: kaç porsiyon (default_portion_g) yendiği; 0.5 olabilir |
| `entries[].grams_basis` | eaten / with_shell, null olabilir |  | Kabuğu, çekirdeği ya da kemiğiyle tartıldıysa with_shell, yenen gramı sunucu hesaplar; verilmezse eaten |
| `entries[].name` | metin, null olabilir |  | Yalnızca serbest kayıtta |
| `entries[].nutrients` | anahtar-değer, null olabilir |  | Yalnızca serbest kayıtta: kaydın toplamı, 100 gramın değeri değil. Bilinmeyen yazılmaz |
| `entries[].quantity_text` | metin, null olabilir |  | Miktar metni, örnek: "2 küçük paket" |
| `entries[].source` | weighed / label / database / photo_estimate / general_estimate | evet | Değerlerin kaynağı. weighed: tartıldı, label: etiket, database: besin veritabanı (USDA, TürKomp), photo_estimate: fotoğraf, general_estimate: genel bilgi |
| `entries[].confidence` | low / medium / high | evet | Değerlere ne kadar güvenildiği. Tahmin edilen değerde low |
| `entries[].note` | metin, null olabilir |  |  |

## update_entries

**Kayıtları düzelt** · yazar, var olanı değiştirebilir

Kayıtları düzeltir, tek çağrıda 1-100; biri geçersizse hiçbiri yazılmaz. id (log_entries ya da list_entries'ten) ve yalnızca değişen alanlar verilir.

- Kütüphane kaydında miktar değişince besinler yeniden hesaplanır. Serbest kayıtta hesaplanmaz: gram değişiyorsa yeni toplamlar nutrients ile birlikte verilir.
- nutrients içinde yalnızca verilenler değişir; değerler yine kaydın toplamıdır, null "bilinmiyor" yapar.
- Kaydın yiyeceği değiştirilemez; kayıt silinip doğrusu yeniden girilir.

Yanıttaki günlük özet log_entries'teki gibidir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `entries` | liste | evet |  |
| `entries[].id` | tam sayı | evet |  |
| `entries[].eaten_at` | zaman ya da gün |  | log_entries'teki gibi |
| `entries[].day` | gün |  | log_entries'teki gibi |
| `entries[].meal` | breakfast / lunch / dinner / snack / supplement |  |  |
| `entries[].name` | metin |  |  |
| `entries[].grams` | sayı |  | log_entries'teki gibi |
| `entries[].portions` | sayı |  | log_entries'teki gibi |
| `entries[].grams_basis` | eaten / with_shell |  | log_entries'teki gibi |
| `entries[].nutrients` | anahtar-değer |  | Yalnızca verilenler değişir. grams ile gelirse yeni gramın değerleridir |
| `entries[].quantity_text` | metin, null olabilir |  | log_entries'teki gibi |
| `entries[].source` | weighed / label / database / photo_estimate / general_estimate |  | log_entries'teki gibi |
| `entries[].confidence` | low / medium / high |  | log_entries'teki gibi |
| `entries[].note` | metin, null olabilir |  |  |

## delete_entry

**Kaydı sil** · yazar, var olanı değiştirebilir

Kaydı siler, özetlerden düşer; restore_entry aynı id ile geri getirir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `id` | tam sayı | evet |  |

## restore_entry

**Silinen kaydı geri getir** · yazar, yalnızca ekler

Silinmiş kaydı geri getirir. id bilinmiyorsa list_entries include_deleted: true ile bulunur.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `id` | tam sayı | evet |  |

## list_entries

**Kayıtları listele** · yalnızca okur

Kayıtları en yeni gün başta listeler. Kayıt kimliği bulmak ya da ne yendiğine bakmak içindir; toplamlar get_summary'dedir.

macros'ta null olan ve nutrients'ta olmayan besin bilinmiyor demektir. include_nutrients: true ile gelen nutrients özetlerden ince yuvarlanır, hesap bunlardan yapılır. Boş alanlar yazılmaz.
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

## log_water

**Su ekle ya da sil** · yazar, var olanı değiştirebilir

İçilen suyu ekler (drinks), yanlış ekleneni siler (remove); biri geçersizse hiçbiri yazılmaz. Düzeltmek için aynı çağrıda yanlışı silinip doğrusu eklenir.

İçme suyu ve maden suyu buraya yazılır, log_entries'e değil. Çay, kahve, ayran ve öteki içecekler buraya yazılmaz, onların yeri log_entries'tir. Miktar söylenmediyse bardak 250, küçük şişe 500 ml sayılır ve bu kullanıcıya söylenir.

Yanıt: etkilenen her günün toplamı, hedef varsa hedefi ve kalanı (aşıldıysa eksi), o günün su kayıtları. total_ml null ise o gün su yazılmamıştır.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `drinks` | liste |  | Eklenecek su |
| `drinks[].amount_ml` | tam sayı | evet | ml |
| `drinks[].drunk_at` | zaman ya da gün |  | İçildiği zaman, log_entries'teki eaten_at gibi. Verilmezse şimdi |
| `drinks[].day` | gün |  | log_entries'teki gibi |
| `remove` | liste |  | Silinecek su kayıtlarının kimlikleri |

## get_summary

**Gün, hafta ya da ay özeti** · yalnızca okur

Bir günün, haftanın (pazartesiden pazara) ya da takvim ayının besin toplamlarını hedeflerle karşılaştırır.

- daily_average kayıtlı günlerin (logged_days) ortalamasıdır, takvim gününün değil; haftada ve ayda yazılır.
- entries_with_data entry_count'tan küçükse toplam eksiktir: gerçek toplam daha yüksek, gerçek kalan daha az olabilir.
- no_data: verisi hiçbir kayıtta olmayan besinler. Bilinmiyor demektir, sıfır değil.
- water'ın toplamı log_water kayıtlarındandır, hiç eksik olmaz; ortalaması su yazılan günlerindir. drinks o günün su kayıtlarıdır, haftada ve ayda yazılmaz.
- target günlük hedeftir (type'ın anlamı set_targets'ta), yoksa hedef konmamıştır. target_percent ve status günlük ortalamaya göredir; met: hedef tuttu (around için %90–110); low: min ya da around hedefin yarısının altında; over: max sınırı ya da around hedefin %110 üstü aşıldı; neutral: hiçbiri.
- remaining: hedef eksi total, hedef aşıldıysa eksi; yalnızca günde yazılır.
- Hedefler target_date gününden okunur; target.valid_from yazılıysa hedef dönem içinde o gün değişmiştir.
- low_confidence_energy: kalorinin düşük güvenli tahminlerden gelen kısmı.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `period` | day / week / month |  | day: gün, week: pazartesi başlayan hafta, month: takvim ayı |
| `date` | gün |  | Dönemin içindeki herhangi bir gün. Verilmezse bugün |
| `nutrient_keys` | liste |  | Yalnızca bu besinler, örnek: ["energy", "protein"]. Verilmezse hepsi |

## get_targets

**Günlük hedefler** · yalnızca okur

Verilen günde geçerli günlük hedefler; type'ın anlamı set_targets'tadır. valid_from hedefin başladığı gün, without_target hedefi olmayan besinlerdir.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `date` | gün |  | Verilmezse bugün |

## set_targets

**Hedefleri değiştir** · yazar, var olanı değiştirebilir

Günlük hedefleri bir tarihten itibaren değiştirir; biri geçersizse hiçbiri yazılmaz. Verilmeyen besinlerin hedefi aynı kalır.

- Kalori, karbonhidrat ve yağ çoğu zaman around, protein ve lif min, sodyum max'tır; kullanıcı başka türlü isterse onun dediği yazılır.
- valid_from çoğu zaman bugündür. Önceki günler eski hedefiyle kalır; geçmiş bir tarih verilirse o günden sonraki özetler de değişir. Aynı besin ve tarih yeniden verilirse o hedef düzeltilir.

Yanıttaki targets bugünküdür; ileri tarihli hedef orada henüz görünmez.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `targets` | liste | evet |  |
| `targets[].nutrient_key` | metin | evet | Besinin get_meta'daki anahtarı |
| `targets[].amount` | sayı, null olabilir | evet | Günlük miktar, get_meta'daki birimde. null hedefi kaldırır |
| `targets[].type` | min / max / around | evet | min: ulaşılacak hedef, max: aşılmayacak üst sınır, around: yaklaşılacak değer (hedefin %90–110 arası tamam sayılır) |
| `targets[].valid_from` | gün | evet | Hedefin geçerli olduğu ilk gün |

## get_profile

**Profil ve kalori önerisi** · yalnızca okur

Beden bilgilerini, saat ayarlarını, bunlardan hesaplanan günlük kalori ve makro önerisini (suggestion) ve öteki besinlerin yaşa ve cinsiyete göre resmî değerlerini (reference_values) verir.

İkisi de yazılmış hedef değildir, geçerli hedefler get_targets'tadır; kullanıcı onaylarsa set_targets ile yazılır.
suggestion sunucunun hesabıdır (Mifflin-St Jeor): energy kcal, ötekiler gram; kalori, karbonhidrat ve yağ type around, protein type min.
reference_values sağlıklı yetişkin içindir, hamilelik ve emzirme için değildir. Kullanıcının hedefi farklıysa onu kendisi koymuş olabilir, sormadan değiştirilmez.
missing_fields boş değilse ikisi de null'dur; eksik bilgiler kullanıcıdan alınıp update_profile ile yazılır, tahmin edilmez.
basis: hesaptaki yaş, bazal metabolizma, amaç uygulanmadan önceki günlük harcama (kcal) ve amaç. Profilde lose, burada maintain ise kişinin kilosu boyuna göre düşüktür ve öneri kilo verdirmez.

Girdisi yok.

## update_profile

**Profili güncelle** · yazar, var olanı değiştirebilir

Beden bilgilerini ya da saat ayarlarını değiştirir, hedefleri değiştirmez. Yalnızca verilen alanlar değişir, beden bilgileri null ile silinir. Yalnızca kullanıcının söylediği bilgiler yazılır.

activity_level: sedentary düzenli hareket yok, light haftada 1–3 gün, moderate haftada 3–5 gün, active haftada 6–7 gün, very_active her gün ağır çalışma. goal: lose kilo vermek (günlük harcamanın %15 altı), maintain kiloyu korumak (günlük harcama kadar), gain kilo almak (günlük harcamanın %10 üstü).
day_start 04:00 ise gece 03:30'da yenen önceki güne yazılır. Bu ve time_zone değişince eski kayıtların günü değişmez.

| Alan | Tip | Zorunlu | Açıklama |
|---|---|---|---|
| `client_request_id` | metin | evet | Benzersiz kimlik (UUID). Her yazmada yenisi, yeniden denenirken aynısı |
| `birth_year` | tam sayı, null olabilir |  |  |
| `sex` | male / female, null olabilir |  |  |
| `height_cm` | sayı, null olabilir |  |  |
| `weight_kg` | sayı, null olabilir |  |  |
| `activity_level` | sedentary / light / moderate / active / very_active, null olabilir |  |  |
| `goal` | lose / maintain / gain, null olabilir |  |  |
| `time_zone` | metin |  | IANA adı, örnek: Europe/Istanbul |
| `day_start` | metin |  | Günün başladığı yerel saat, SS:DD |
