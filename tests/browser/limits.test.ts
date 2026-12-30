import { afterAll, beforeAll, expect, test } from "vitest";
import { LIMITS } from "../../src/server/http/limits.ts";
import { openSite, requestsDuring, type Site } from "./site.ts";

// İstek sınırı sitede: ne söylediği ve olağan kullanımın ona uzaklığı.

let site: Site;
beforeAll(async () => {
  site = await openSite();
  await site.start();
});
afterAll(() => site?.close());

test("bütün sayfaları gezmek sınırın yanına yaklaşmaz", async () => {
  const requests = await requestsDuring(site.page, async () => {
    for (const path of ["/app", "/app/week", "/app/targets", "/app/history", "/app/account"]) {
      await site.page.goto(site.appUrl + path);
      await site.page.waitForLoadState("networkidle");
    }
  });
  const api = requests.filter((request) => request.includes(" /api/"));
  expect(api.length).toBeGreaterThan(5);
  expect(api.length).toBeLessThan(LIMITS.api.max / 10);
});

test("sınır aşılınca sayfa ne yapılacağını söyler; formda yazılanlar durur", async () => {
  const { page } = site;
  await page.goto(`${site.appUrl}/app/targets`);
  await page.waitForLoadState("networkidle");
  await page.locator("main").getByRole("button", { name: /^Profil / }).click();
  const weight = page.getByRole("dialog").getByLabel("Kilo", { exact: true });
  await weight.fill("76");
  const statuses = await page.evaluate<number[]>(
    `Promise.all(Array.from({ length: ${LIMITS.api.max} }, () => fetch("/api/account").then(({ status }) => status)))`,
  );
  expect(statuses).toContain(429);
  await page.getByRole("dialog").getByRole("button", { name: "Kaydet" }).click();
  expect(await page.getByRole("dialog").getByRole("alert").innerText()).toMatch(
    /^Kısa sürede çok fazla istek geldi\. \d+ saniye sonra yeniden dene\. Yazdıkların duruyor\.$/,
  );
  expect(await weight.inputValue()).toBe("76");
  await page.goto(`${site.appUrl}/app`);
  await page.getByText(/Kısa sürede çok fazla istek geldi\. \d+ saniye sonra yeniden dene\.$/).first().waitFor();
});
