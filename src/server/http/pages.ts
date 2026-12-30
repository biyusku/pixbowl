/** Uygulamanın adresi; sayfaları altındadır. Önek yalnızca burada yazar. */
const APP = "/app";

/**
 * Sitenin sayfaları. Adresler her dilde İngilizcedir ve yayından sonra değişmez; değişirse eskisi old-addresses.ts'e
 * yazılır. Bağlantılar buradan alınır; burada olup web tarafında karşılığı olmayan sayfa derlenmez.
 */
export const PAGE = {
  today: APP,
  week: `${APP}/week`,
  targets: `${APP}/targets`,
  account: `${APP}/account`,
  history: `${APP}/history`,
  signIn: `${APP}/login`,
  signUp: `${APP}/signup`,
  newPassword: `${APP}/reset-password`,
  start: `${APP}/start`,
  calculate: `${APP}/calculate`,
  connect: `${APP}/connect`,
  consent: `${APP}/consent`,
  error: `${APP}/error`,
  privacy: "/privacy",
} as const;
export type PagePath = (typeof PAGE)[keyof typeof PAGE];
export const PAGES: readonly PagePath[] = Object.values(PAGE);
/** Bir sayfaya bağlantı: yolu, varsa sorgusuyla. */
export type Href = PagePath | `${PagePath}?${string}`;

/** Karşılama sayfasının (src/web/landing) Türkçesi. */
export const LANDING_TR = "/tr";
/** Uygulama arama motorlarına kapalıdır; karşılama ve aydınlatma metni açıktır. */
export const APP_PATHS = `${APP}/*`;
