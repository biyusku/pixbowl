import { connect } from "node:net";
import { afterAll, beforeAll, expect, test } from "vitest";
import { openSite, type Site } from "./site.ts";

let site: Site;
beforeAll(async () => {
  site = await openSite();
});
afterAll(() => site?.close());

test("istek gelmemiş açık bağlantı sunucunun kapanmasını bekletmez", async () => {
  await site.startServer();
  const socket = connect(Number(new URL(site.appUrl).port), "localhost").on("error", () => {});
  await new Promise((resolve) => socket.once("connect", resolve));
  // Bağlantı sunucuya ulaşmış olsun.
  expect((await fetch(`${site.appUrl}/health`)).status).toBe(200);
  const start = performance.now();
  expect(await site.stopServer()).toBe(0);
  expect(performance.now() - start).toBeLessThan(10_000);
  socket.destroy();
}, 20_000);
