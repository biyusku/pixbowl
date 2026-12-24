/** İlk açılışın nerede kaldığı sunucudadır: yarıda bırakan, başka cihazdan da oradan sürer; bitiren bir daha görmez. */
import { expect, test } from "vitest";
import { addUser, ME } from "../database.ts";
import { startApp } from "../helpers.ts";
import { CONSENT } from "../settled.ts";
import { startSite } from "./helpers.ts";

/** Yeni açılmış, ilk açılışını bitirmemiş hesap. */
async function start() {
  const app = await startApp();
  const site = await startSite(app);
  await app.db.$client.query("update profile set first_run_step = 'targets' where user_id = $1", [ME]);
  const step = async () => (await site.call("GET", "/api/start")).data.step;
  const finish = (body: object) => site.call("POST", "/api/start/step", { body });
  return { ...site, app, step, finish };
}

test("yeni hesap ilk açılışın başındadır", async () => {
  const app = await startApp();
  await addUser(app.db, "yeni", { settled: false });
  const { rows } = await app.db.$client.query("select first_run_step from profile where user_id = 'yeni'");
  expect(rows).toEqual([{ first_run_step: "targets" }]);
});

test("biten sayfadan sonrakine geçilir, geri dönülmez", async () => {
  const { step, finish } = await start();
  expect(await step()).toBe("targets");
  expect((await finish({ step: "targets" })).data).toEqual({ consent: "given", step: "connect" });
  expect((await finish({ step: "targets" })).data.step).toBe("connect");
  expect((await finish({ step: "connect" })).data.step).toBe("done");
  // Yinelenen istek, geride kalmış sekme ve bitmiş olanı yeniden bitirmek bir şey değiştirmez.
  for (const again of ["targets", "connect", "done"]) expect((await finish({ step: again })).data.step).toBe("done");
  expect(await step()).toBe("done");
});

test("bitmemiş sayfanın ötesindekini bitirmek sırayı atlatmaz; tanınmayan sayfa reddedilir", async () => {
  const { step, finish } = await start();
  for (const later of ["connect", "done"]) expect((await finish({ step: later })).data.step).toBe("targets");
  for (const body of [{ step: "olmayan" }, {}, { step: "targets", user_id: "komsu" }]) expect((await finish(body)).status).toBe(400);
  expect(await step()).toBe("targets");
});

test("bir kişinin ilerlemesi ötekini etkilemez", async () => {
  const { app, finish, step } = await start();
  const neighbor = await startSite(app, "komsu");
  await app.db.$client.query("update profile set first_run_step = 'targets'");
  await finish({ step: "targets" });
  expect((await neighbor.call("GET", "/api/start")).data.step).toBe("targets");
  expect(await step()).toBe("connect");
});

test("rıza yenilenince ilk açılış baştan başlamaz", async () => {
  const { app, call, finish } = await start();
  for (const step of ["targets", "connect"]) await finish({ step });
  await app.db.$client.query("update consents set notice_version = '2025-01-01'");
  expect((await call("POST", "/api/start/consent", { body: CONSENT })).data).toEqual({ consent: "given", step: "done" });
});
