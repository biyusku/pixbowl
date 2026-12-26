# Yanıt boyu

Bu dosyayı `tests/tools/size.test.ts` üretir, elle düzenlenmez. Yenilemek için:
`pnpm vitest run tests/tools/size.test.ts -u`.

Karakter sayısı, yüzlüğe yukarı yuvarlanmış. İstemciye giden sonucun tamamıdır: aynı veri metin ve yapı
olarak iki kez gider. En kötü durumlarda adlar ve notlar, kaçışlanınca en çok yer tutan karakterle doludur.

| Araç | Tipik | En kötü |
|---|---|---|
| `get_meta` | 4.600 | 4.600 |
| `search_foods` | 1.600 (bir sonuç) | 80.400 (200'lük sayfa, 30 uzun eş ad, bütün besinler) |
| `upsert_foods` | 700 (yeni yiyecek) | 89.900 (50 yiyecek, bütün besinler, 60 aynı adlı yiyecek) |
| `log_entries` | 2.200 (üç kayıt) | 95.200 (100 kayıt, 100 ayrı gün, hepsi uyarılı) |
| `update_entries` | 1.900 (bir kayıtta gram değişir) | 92.300 (100 kayıt 100 ayrı güne, bütün besinler, hepsi uyarılı) |
| `delete_entry` | 1.800 | 9.800 (bütün sınırlar aşılmış gün) |
| `restore_entry` | 1.800 | 9.900 (aynı) |
| `list_entries` | 2.800 (bugün, 6 kayıt) | 88.900 (200'lük sayfa, uzun notlar, bütün besinler) |
| `get_summary` | 2.200 (bugün) | 11.100 (ay, her hedef değişmiş) |
| `get_targets` | 3.600 | 5.000 (24 hedef) |
| `set_targets` | 4.000 (bir hedef) | 23.300 (100 hedef) |
| `update_profile` | 800 (kilo) | 3.000 (dolu profil) |
| `get_profile` | 800 (eksik profil) | 3.000 (dolu profil) |
| Hata yanıtı | | 25.600 (100 kayıt, 200'den çok sorun) |
| `tools/list` | 44.100 | aynı |
