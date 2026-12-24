/** Sitenin adresleri. Web tarafı tipini buradan alır; burada olup orada olmayan sayfa derlenmez. */
export const PAGES = ["/", "/hafta", "/hedefler", "/hesap", "/gecmis", "/giris", "/basla", "/hesapla", "/bagla", "/onay", "/gizlilik", "/hata"] as const;
/** Arama motorlarına açık olanlar: oturum istemeyen ve kendi içeriği olan sayfalar. `/giris` tanıtımın kısa halidir. */
export const PUBLIC_PAGES: readonly PagePath[] = ["/", "/gizlilik"];
export type PagePath = (typeof PAGES)[number];
