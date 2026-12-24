/** Sitenin adresleri. Web tarafı tipini buradan alır; burada olup orada olmayan sayfa derlenmez. */
export const PAGES = ["/", "/hafta", "/hedefler", "/hesap", "/gecmis", "/giris", "/basla", "/onay", "/gizlilik", "/hata"] as const;
export type PagePath = (typeof PAGES)[number];
