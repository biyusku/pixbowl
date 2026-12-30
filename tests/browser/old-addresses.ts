import { expect } from "vitest";

const OLD = /["'`(=]\/(hafta|hedefler|hesap|gecmis|giris|kayit|parola|basla|hesapla|bagla|onay|gizlilik|hata|simge|paylasim)(?![\p{L}\d-])|[?&](gun|sekme|silindi|profil)(?![\p{L}\d])|["'`](gun|sekme|silindi|profil)["'`]/gu;

/** Verilen sayfalarda ve onların yüklediği bütün betik ve biçim dosyalarında eski adres arar. */
export async function expectNoOldAddress(appUrl: string, pages: string[]) {
  // Aramanın kendisi çalışıyor.
  expect(`href:"/giris" x("/simge/a.png") \`/?gun=\${a}\` get("gun")`.match(OLD)).toHaveLength(4);
  const seen = new Map<string, string>();
  async function read(path: string) {
    if (seen.has(path)) return;
    const response = await fetch(new URL(path, appUrl));
    expect(response.status, path).toBe(200);
    const text = await response.text();
    seen.set(path, text);
    for (const [, file] of text.matchAll(/["'`(](?:\/|\.\/|\.\.\/)?((?:assets\/)?[\w.-]+-[\w-]{8}\.(?:js|css))["'`)]/g)) await read(`/assets/${file!.replace("assets/", "")}`);
  }
  for (const path of pages) await read(path);
  for (const [path, text] of seen) expect([path, text.match(OLD)]).toEqual([path, null]);
  expect([...seen.keys()].some((path) => path.endsWith(".js"))).toBe(true);
  expect([...seen.keys()].some((path) => path.endsWith(".css"))).toBe(true);
}
