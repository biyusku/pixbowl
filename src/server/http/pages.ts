/** Sitenin adresleri. Web tarafı tipini buradan alır; burada olup orada olmayan sayfa derlenmez. */
export const PAGES = ["/", "/hafta", "/hedefler", "/hesap", "/gecmis", "/giris", "/onay", "/hata"] as const;
export type PagePath = (typeof PAGES)[number];
