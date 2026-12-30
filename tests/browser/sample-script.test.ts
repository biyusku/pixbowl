import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterAll, beforeAll, expect, onTestFinished, test } from "vitest";
import { enter, openSite, type Site } from "./site.ts";

// `pnpm sample` (docs/parca-5b.md, ölçüt 19): sunucuda uç açmadan dolu bir hesaba girilir.
// `pnpm sample yeni` (docs/parca-5c.md, ölçüt 14): ilk açılışı bekleyen bir hesaba girilir.

let site: Site;
beforeAll(async () => {
  site = await openSite();
  await site.start();
});
afterAll(() => site?.close());

/** Betiği `.env`'deki değerlerle çalıştırır; yazdırdığı bağlantı ve bitişi. */
async function runSample(...args: string[]) {
  const script = spawn("node", ["--import", "tsx", "scripts/sample.ts", ...args], { env: { PATH: process.env.PATH, ...site.environment }, stdio: ["ignore", "pipe", "inherit"] });
  onTestFinished(() => void script.kill());
  const exited = once(script, "exit");
  let output = "";
  for await (const chunk of script.stdout) {
    output += String(chunk);
    const link = /http:\/\/localhost:\S+/.exec(output)?.[0];
    if (link) return { link, output, exited };
  }
  throw new Error(`Betik bağlantı yazmadı: ${output}`);
}

test("betik örnek hesabı açar, bağlantısı bir kez girer; ikinci çalıştırma kayıtları çoğaltmaz, gerçek hesap boş kalır", async () => {
  const { page, appUrl } = site;
  const cards = () => page.getByRole("region", { name: "Ne yedin" }).getByRole("listitem").count();
  expect(await cards()).toBe(0);

  const first = await runSample();
  expect((await fetch(new URL("/baska", first.link))).status).toBe(404);
  await page.goto(first.link);
  await page.getByText("Soslu makarna").waitFor();
  expect(new URL(page.url()).origin).toBe(appUrl);
  const entries = await cards();
  expect(entries).toBeGreaterThan(0);
  await first.exited;
  await expect(fetch(first.link)).rejects.toThrow();

  const second = await runSample();
  expect(second.output).not.toContain("yazıldı");
  await page.goto(second.link);
  await page.getByText("Soslu makarna").waitFor();
  expect(await cards()).toBe(entries);

  // Yazdırdığı parolayla giriş sayfasından da girilir.
  const [, email = "", password = ""] = /(\S+@\S+), parolası (\S+)/.exec(second.output) ?? [];
  await page.context().clearCookies();
  await page.goto(`${appUrl}/app/login`);
  await enter(page, email, { password });
  await page.getByText("Soslu makarna").waitFor();
});

test("yeni: ilk açılıştaki hesabı verir, her çalıştırmada baştan başlatır, dolu hesaba dokunmaz", async () => {
  const { page } = site;
  const heading = (name: string) => page.getByRole("heading", { name, exact: true }).waitFor();
  await page.goto((await runSample("yeni")).link);
  await heading("Başlamadan önce");
  for (const box of await page.getByRole("checkbox").all()) await box.check();
  await page.getByRole("button", { name: "Devam et" }).click();
  await heading("Hedeflerin için");

  await page.goto((await runSample("yeni")).link);
  await heading("Başlamadan önce");

  await page.goto((await runSample()).link);
  await page.getByText("Soslu makarna").waitFor();
});
