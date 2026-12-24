/** Yanlış parola ve hesap açma sınırları: kimin durduğu, hesabın sahibinin durmadığı, sunucunun boğulmadığı. */
import { beforeEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { createHasher, createTurns, TooBusy } from "../src/server/auth/password.ts";
import { LIMITS } from "../src/server/http/limits.ts";
import { startApp, type TestApp } from "./helpers.ts";
import { openVisitor } from "./visitor.ts";

const DENIZ = "deniz@ornek.test";
const PASSWORD = "ıhlamur çayı 7";
const { password: NARROW, passwordAnywhere: WIDE, signUp: SIGN_UP } = LIMITS;

let app: TestApp;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-19T12:00:00Z") });
  for (const level of ["log", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation(() => {});
  onTestFinished(() => void vi.useRealTimers());
  onTestFinished(() => void vi.restoreAllMocks());
  app = await startApp({ connections: 3 });
});
const pass = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

/** O ağdaki bir tarayıcı. */
const from = (network: string) => {
  const visitor = openVisitor(app);
  const headers = { "x-real-ip": network };
  return {
    ...visitor,
    enter: (password: string, email = DENIZ) => visitor.enter(email, password, {}, headers),
    signUp: (email: string, password = PASSWORD) => visitor.signUp(email, password, {}, headers),
    change: (current_password: string, new_password: string) =>
      visitor.ask("/api/auth/change-password", { current_password, new_password }, { ...headers, "x-shown-account": encodeURIComponent(DENIZ) }),
  };
};
const [HOME, STRANGER] = ["203.0.113.1", "198.51.100.1"];
/** Gerçek özet hesaplanmadan yanlış denir: yüzlerce deneme testi ve bilgisayarı yormasın. Doğru parola yine doğrudur. */
async function withoutHashing() {
  const { password } = await app.auth.$context;
  vi.spyOn(password, "hash").mockResolvedValue("özet");
  return vi.spyOn(password, "verify").mockImplementation(async ({ password: given }) => given === PASSWORD);
}

describe("yanlış parola", () => {
  test("bir ağ bir hesabı sınıra kadar dener; sonra doğru parola da geçmez, parolaya hiç bakılmaz, süre dolunca geçer", async () => {
    await from(HOME).signUp(DENIZ);
    const verify = await withoutHashing();
    const stranger = from(STRANGER);
    for (let index = 0; index < NARROW.max; index++) expect((await stranger.enter(`yanlış ${index}`)).status).toBe(401);
    pass(60);
    verify.mockClear();
    const refused = await stranger.enter(PASSWORD);
    expect(refused).toMatchObject({ status: 429, data: { code: "too_many_attempts", message: "Çok fazla yanlış deneme oldu. 14 dakika sonra yeniden dene." } });
    expect(refused.headers.get("retry-after")).toBe(String(NARROW.seconds - 60));
    expect(verify).not.toHaveBeenCalled();
    // Hesabın sahibi kendi ağından, aynı ağdaki başka biri de kendi hesabına girer.
    expect((await from(HOME).enter(PASSWORD)).status).toBe(200);
    expect((await stranger.enter("yanlış", "bora@ornek.test")).status).toBe(401);
    // Sahibinin girmesi yabancının sayacını sıfırlamaz.
    expect((await stranger.enter(PASSWORD)).status).toBe(429);
    pass(NARROW.seconds - 60);
    expect((await stranger.enter(PASSWORD)).status).toBe(200);
  });

  test("doğru giriş sayacı sıfırlar", async () => {
    await from(HOME).signUp(DENIZ);
    await withoutHashing();
    for (let round = 0; round < 3; round++) {
      for (let index = 1; index < NARROW.max; index++) expect((await from(HOME).enter("yanlış parola")).status).toBe(401);
      expect((await from(HOME).enter(PASSWORD)).status).toBe(200);
    }
  });

  test("büyük harf ve boşluk sayacı aşırtmaz", async () => {
    await from(HOME).signUp(DENIZ);
    await withoutHashing();
    const spellings = [DENIZ, DENIZ.toUpperCase(), ` ${DENIZ}`, "Deniz@ornek.test"];
    for (let index = 0; index < NARROW.max; index++) await from(HOME).enter("yanlış", spellings[index % spellings.length]);
    for (const email of spellings) expect((await from(HOME).enter("yanlış", email)).status).toBe(429);
  });

  test("olmayan hesapta da aynı denemede, aynı yanıtla durulur", async () => {
    await from(HOME).signUp(DENIZ);
    await withoutHashing();
    const seen = [];
    for (const email of [DENIZ, "yok@ornek.test"]) {
      const answers = [];
      for (let index = 0; index <= NARROW.max; index++) {
        const { status, data } = await from(HOME).enter("yanlış", email);
        answers.push({ status, data });
      }
      seen.push(answers);
    }
    expect(seen[0]).toEqual(seen[1]);
    expect(seen[0]?.at(-1)?.status).toBe(429);
  });

  test("aynı anda gelen denemeler sınırı aşamaz", async () => {
    await from(HOME).signUp(DENIZ);
    const verify = await withoutHashing();
    const answers = await Promise.all(Array.from({ length: 3 * NARROW.max }, () => from(STRANGER).enter("yanlış")));
    expect(answers.filter(({ status }) => status === 401)).toHaveLength(NARROW.max);
    expect(verify).toHaveBeenCalledTimes(NARROW.max);
  });

  test("tek ağ ne kadar denerse denesin hesabın sahibini kilitleyemez; çok ağdan deneyen geniş sınırda durur", async () => {
    await from(HOME).signUp(DENIZ);
    const verify = await withoutHashing();
    for (let index = 0; index < WIDE.max + 50; index++) {
      // Adres başına giriş sınırı (dakikada 60) araya girmesin.
      if (index % 50 === 0) pass(61);
      await from(STRANGER).enter("yanlış");
    }
    expect((await from(HOME).enter(PASSWORD)).status).toBe(200);

    verify.mockClear();
    const networks = Array.from({ length: WIDE.max / NARROW.max + 3 }, (_, index) => `198.51.100.${index + 10}`);
    for (const network of networks) for (let index = 0; index < NARROW.max; index++) await from(network).enter("yanlış");
    expect(verify).toHaveBeenCalledTimes(WIDE.max);
    // Bu kadar dağınık saldırıda sahibi de bir süre bekler; açık oturumu sürer.
    const refused = await from(HOME).enter(PASSWORD);
    expect([refused.status, refused.data.code]).toEqual([429, "too_many_attempts"]);
    pass(WIDE.seconds);
    expect((await from(HOME).enter(PASSWORD)).status).toBe(200);
  });

  test("parola değiştirme girişle aynı sayaçtadır; doğru parola sayacı sıfırlar", async () => {
    const owner = from(HOME);
    await owner.signUp(DENIZ);
    const verify = await withoutHashing();
    for (let index = 1; index < NARROW.max; index++) expect((await owner.change("yanlış", "yepyeni bir parola")).status).toBe(403);
    expect((await owner.change(PASSWORD, "yepyeni bir parola")).status).toBe(200);
    for (let index = 0; index < NARROW.max / 2; index++) await owner.change("yanlış", "başka bir parola");
    for (let index = 0; index < NARROW.max / 2; index++) await from(HOME).enter("yanlış");
    verify.mockClear();
    expect((await owner.change(PASSWORD, "başka bir parola")).data.code).toBe("too_many_attempts");
    expect((await from(HOME).enter(PASSWORD)).data.code).toBe("too_many_attempts");
    expect(verify).not.toHaveBeenCalled();
  });
});

test("bir ağdan açılabilecek hesap sınırlıdır; kurala uymayan istek sayılmaz, başka ağ ve giriş etkilenmez", async () => {
  await withoutHashing();
  for (let index = 0; index < 20; index++) expect((await from(STRANGER).signUp(`kisi${index}@ornek.test`, "12345678")).status).toBe(400);
  for (let index = 0; index < SIGN_UP.max; index++) expect((await from(STRANGER).signUp(`kisi${index}@ornek.test`)).status).toBe(200);
  // Kayıtlı e-postayı tarayan da burada durur.
  for (const email of ["kisi1@ornek.test", "yeni@ornek.test"]) expect(await from(STRANGER).signUp(email)).toMatchObject({ status: 429, data: { code: "too_many_requests" } });
  expect((await from(STRANGER).enter("yanlış", "kisi1@ornek.test")).status).toBe(401);
  expect((await from(HOME).signUp("yeni@ornek.test")).status).toBe(200);
  pass(SIGN_UP.seconds);
  expect((await from(STRANGER).signUp("sonra@ornek.test")).status).toBe(200);
});

describe("özet sırası", () => {
  test("aynı anda en çok iki iş çalışır, sıra dolunca hemen reddedilir; hata veren iş yerini bırakır", async () => {
    const inTurn = createTurns({ running: 2, waiting: 3 });
    let running = 0;
    let most = 0;
    const work = (fails = false) =>
      inTurn(async () => {
        most = Math.max(most, ++running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        if (fails) throw new Error("bozuk");
        return "tamam";
      });
    const first = await Promise.allSettled([work(), work(true), work(true), work(), work(), work(), work()]);
    expect(first.map((result) => (result.status === "fulfilled" ? result.value : (result.reason as Error).constructor.name))).toEqual([
      "tamam", "Error", "Error", "tamam", "tamam", "TooBusy", "TooBusy",
    ]);
    expect(most).toBe(2);
    most = 0;
    await Promise.all([work(), work(), work()]);
    expect([most, running]).toEqual([2, 0]);
  });

  test("özet de doğrulama da aynı sıradadır: 52 iş kabul edilir, fazlası hemen reddedilir", async () => {
    const hasher = createHasher();
    const hash = await hasher.hash(PASSWORD);
    const all = await Promise.allSettled(Array.from({ length: 60 }, (_, index) => (index % 2 ? hasher.hash(PASSWORD) : hasher.verify({ hash, password: PASSWORD }))));
    expect(all.map(({ status }) => status)).toEqual([...Array<string>(52).fill("fulfilled"), ...Array<string>(8).fill("rejected")]);
  });

  test("sıra doluyken giriş ve hesap açma ne yapılacağını söyler", async () => {
    await from(HOME).signUp(DENIZ);
    const { password } = await app.auth.$context;
    vi.spyOn(password, "verify").mockRejectedValue(new TooBusy());
    vi.spyOn(password, "hash").mockRejectedValue(new TooBusy());
    const busy = { status: 503, data: { code: "busy", message: "Şu an çok kişi giriş yapıyor. Birkaç saniye sonra yeniden dene." } };
    expect(await from(HOME).enter(PASSWORD)).toMatchObject(busy);
    expect(await from(HOME).signUp("bora@ornek.test")).toMatchObject(busy);
  });
});
