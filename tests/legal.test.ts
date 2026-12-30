import { expect, test } from "vitest";
import { CONTACT_MARK, CONTROLLER_MARK, NOTICE } from "../src/server/legal/notice.ts";

test("aydınlatma metni işleyeni ve iletişim adresini söyler; depoda ad ve adres yazmaz", () => {
  const text = JSON.stringify(NOTICE);
  expect(text).toContain(CONTROLLER_MARK);
  expect(text).toContain(CONTACT_MARK);
  expect(text).not.toMatch(/\S@\S/);
});
