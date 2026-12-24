/** Hesap: kimin oturumu açık, verisinin kopyası ve silinmesi. */
import { expect, test } from "vitest";
import { startSite } from "./helpers.ts";

test("oturumu açık kişinin adı ve e-postası; başka hiçbir alan verilmez", async () => {
  const { call } = await startSite();
  const { status, data } = await call("GET", "/api/account");
  expect([status, data]).toEqual([200, { name: "Ad ben", email: "ben@ornek.test" }]);
});
