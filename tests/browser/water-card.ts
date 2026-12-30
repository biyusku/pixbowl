import type { Page } from "playwright";
import { getSummary } from "../../src/server/services/summary.ts";
import type { asClaude } from "./sample.ts";
import type { Site } from "./site.ts";

/** Sayfanın günü; sunucunun saati bu günün öğleninden başlar. */
export const TODAY = "2026-12-19";

/** Su kartının sayfadaki yerleri. */
export function waterOn(page: Page, site: Site, claude: ReturnType<typeof asClaude>) {
  const card = () => page.getByRole("region", { name: "Su", exact: true });
  return {
    card,
    quick: () => card().getByRole("button", { name: /su ekle$/ }),
    opener: () => card().getByRole("button", { name: /litre su/ }),
    dialog: () => page.getByRole("dialog"),
    notice: () => page.getByRole("status").filter({ has: page.getByRole("button", { name: "Kapat" }) }),
    filled: () => card().locator("svg[data-filled]").getAttribute("data-filled"),
    /** Kartın yazısı; sayfa yanıtı işleyene kadar bekler. */
    says: (text: string) => card().getByText(text, { exact: true }).waitFor(),
    drinks: async (date = TODAY) => (await getSummary(claude.me, { date })).water!.drinks,
    async open(path = "/app") {
      await page.goto(`${site.appUrl}${path}`);
      await card().waitFor();
    },
  };
}
