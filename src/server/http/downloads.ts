import type { Context } from "hono";
import { exportData } from "../services/export.ts";
import type { UserDb } from "../db/user.ts";
import { createLimiter, LIMITS, refuse, tooManyRequests } from "./limits.ts";

/**
 * Sürebilecek indirmeler. Hazırlanan dosya bir veritabanı bağlantısını, inen dosya belleği tutar: sınır olmasa tek
 * kişinin on isteği havuzu doldurur, herkesin isteği düşerdi.
 */
export const DOWNLOADS = {
  /** Sunucuda aynı anda; kişi başına birdir. */
  running: 2,
  /** Bundan uzun süren indirme kesilir: yavaş okuyan biri yeri sonsuza kadar tutamasın. Site de bu kadar bekler. */
  seconds: 120,
  retrySeconds: 15,
};

/** Kullanıcının dosyasını hazırlayıp gönderir. Tutulan yer dosya bitince, bağlantı kopunca ya da süre dolunca geri verilir. */
export function createDownloads() {
  const limit = createLimiter(LIMITS.download);
  const running = new Set<string>();

  return async (c: Context, user: UserDb): Promise<Response> => {
    const refused = running.has(user.userId)
      ? "Dosyan hazırlanıyor ya da iniyor. O bitince yeniden dene."
      : running.size >= DOWNLOADS.running
        ? `Şu anda başkaları dosyasını indiriyor. ${DOWNLOADS.retrySeconds} saniye sonra yeniden dene.`
        : undefined;
    if (refused) return refuse(c, "download_running", refused, DOWNLOADS.retrySeconds);
    const wait = limit(user.userId);
    if (wait > 0) return tooManyRequests(c, wait);

    running.add(user.userId);
    const stop = AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(DOWNLOADS.seconds * 1000)]);
    // Bağlantı hazırlık ile gönderme arasında koparsa gövde hiç okunmaz; yeri yalnızca bu geri verir.
    const giveBack = () => void running.delete(user.userId);
    stop.addEventListener("abort", giveBack, { once: true });
    try {
      const { day, parts } = await exportData(user, { stop });
      c.header("Content-Type", "application/json; charset=UTF-8");
      c.header("Content-Disposition", `attachment; filename="beslenme-${day}.json"`);
      c.header("Content-Length", String(parts.reduce((total, part) => total + part.length, 0)));
      // HEAD isteğinin gövdesi okunmaz.
      if (c.req.raw.method === "HEAD") {
        giveBack();
        return c.body(null);
      }
      return c.body(streamOf(parts, stop, giveBack));
    } catch (error) {
      giveBack();
      // Karşıda kimse yok ya da süre doldu; sunucunun hatası değildir.
      if (stop.aborted) return c.json({ code: "download_stopped", message: "Dosya zamanında hazırlanamadı. Biraz sonra yeniden dene." }, 503);
      throw error;
    }
  };
}

/** Parçaları, karşısı okudukça verir. Gönderilen parça bırakılır: süre sayacı dolana kadar dosya bellekte kalmasın. */
function streamOf(parts: Uint8Array<ArrayBuffer>[], stop: AbortSignal, giveBack: () => void): ReadableStream<Uint8Array<ArrayBuffer>> {
  const done = () => {
    parts.length = 0;
    giveBack();
  };
  return new ReadableStream(
    {
      start: (controller) =>
        stop.addEventListener("abort", () => {
          parts.length = 0;
          controller.error(stop.reason);
        }, { once: true }),
      pull(controller) {
        const part = parts.shift();
        if (part) return controller.enqueue(part);
        done();
        controller.close();
      },
      cancel: done,
    },
    { highWaterMark: 0 },
  );
}
