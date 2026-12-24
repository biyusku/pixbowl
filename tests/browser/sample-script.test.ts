import { spawn } from "node:child_process";
import { once } from "node:events";
import { afterAll, beforeAll, expect, onTestFinished, test } from "vitest";
import { openSite, type Site } from "./site.ts";

// `pnpm sample` (docs/parca-5b.md, ölçüt 19): Google olmadan, sunucuda uç açmadan dolu bir hesaba girilir.

let site: Site;
beforeAll(async () => {
  site = await openSite();
  await site.start();
});
afterAll(() => site?.close());

/** Betiği `.env`'deki değerlerle çalıştırır; yazdırdığı bağlantı ve bitişi. */
async function runSample() {
  const script = spawn("node", ["--import", "tsx", "scripts/sample.ts"], { env: { PATH: process.env.PATH, ...site.environment }, stdio: ["ignore", "pipe", "inherit"] });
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
});
