import { randomUUID } from "node:crypto";
import { expect, onTestFinished, test } from "vitest";
import { catchClaudeReturn, connectClaudeInTab } from "./claude.ts";
import { slidesSideways } from "./plain.ts";
import { openSite } from "./site.ts";

// Yeni kişinin yolu baştan sona (docs/parca-5c.md, ölçüt 1). Sayfaların kendi durumları `start` ve `connect` testlerindedir.

test.each([360, 390])("tanıtımdan başlayan yeni kişi rıza, profil, hedefler ve bağlamadan geçip Bugün'e varır: %s px", async (width) => {
  const site = await openSite({ viewport: { width, height: 780 } });
  onTestFinished(() => site.close());
  const { page, appUrl } = site;
  const arriveAt = async (name: string) => {
    await page.getByRole("heading", { name, exact: true }).waitFor();
    expect(await slidesSideways(page), name).toBe(false);
  };
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const choose = (name: string) => page.locator("label").getByText(name, { exact: true }).click();
  await catchClaudeReturn(page);
  await site.startServer();

  // DENIZ'in hesabı yoktur: giriş onu açar.
  await page.goto(appUrl);
  await arriveAt("Yazman yeter");
  await page.getByRole("button", { name: "Google ile devam et" }).first().click();

  await arriveAt("Başlamadan önce");
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await click("Devam et");

  await arriveAt("Hedeflerin için");
  await choose("Kadın");
  await page.getByLabel("Doğum yılı").fill("1994");
  await page.getByLabel("Boy, cm").fill("165");
  await page.getByLabel("Kilo, kg").fill("62");
  await choose("Az hareketli");
  await choose("Korumak");
  await click("Hedeflerimi hesapla");

  await arriveAt("Hedeflerin hazır");
  await click("Bunlarla başla");

  await arriveAt("Claude’unu bağla");
  const claude = await connectClaudeInTab(page, appUrl);
  await page.getByText("Claude bağlandı").waitFor();
  expect(await slidesSideways(page)).toBe(false);
  await click("Bugüne geç");

  await arriveAt("Bugün");
  expect(new URL(page.url()).pathname).toBe("/");
  // Sayfanın verdiği söz: Claude'a yazılan öğün burada görünür.
  const logged = await claude.callTool({
    name: "log_entries",
    arguments: { client_request_id: randomUUID(), entries: [{ eaten_at: new Date().toISOString(), name: "İki yumurta, bir dilim ekmek", meal: "breakfast", source: "database", confidence: "medium", nutrients: { energy: 240, protein: 15 } }] },
  });
  expect(logged.isError, JSON.stringify(logged.content)).toBeFalsy();
  await claude.close();
  await page.reload();
  await page.getByRole("region", { name: "Ne yedin" }).getByText("İki yumurta, bir dilim ekmek").waitFor();
  await page.getByText(/1\.829\s*kcal/).first().waitFor();
  expect(site.pageErrors).toEqual([]);
});
