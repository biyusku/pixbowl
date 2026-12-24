/** Yayın provasının Docker'ı: yalnızca kendi açtığı, adı `follow-prova-` ile başlayan kaplara dokunur. */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";

export const PREFIX = "follow-prova-";
export const IMAGE = "follow-prova-imaj";
const NETWORK = `${PREFIX}ag`;
const LABEL = "follow.prova=1";
/** Kap başına; ötekilerle birlikte bilgisayarı doldurmasın. */
const LIMITS = ["--memory", "512m", "--memory-swap", "512m", "--cpus", "1"];

type Result = { code: number; out: string };

type Options = { /** Değerleri komut satırında görünmez, docker onları adlarıyla kendi ortamından alır. */ env?: Record<string, string>; timeout?: number; input?: string };

/** Komutun iki çıktısı birlikte. */
export const docker = (args: string[], { env = {}, timeout = 120_000, input }: Options = {}) =>
  new Promise<Result>((resolve) => {
    const child = execFile("docker", args, { env: { ...process.env, ...env }, timeout, maxBuffer: 32 * 1024 * 1024 }, (error, out, err) =>
      resolve({ code: error ? Number(error.code ?? 1) || 1 : 0, out: out + err }),
    );
    child.stdin?.end(input);
  });

async function must(args: string[], options?: Options) {
  const { code, out } = await docker(args, options);
  if (code !== 0) throw new Error(`docker ${args[0]} ${code} ile bitti: ${out.trim().split("\n").at(-1)}`);
  return out.trim();
}

/**
 * Depodaki Dockerfile'ı derler. Bilgisayarı yormayan sınırı yalnızca eski derleyici uygular; o da ara katmanlarını adsız
 * imaj olarak bırakır. Her aşamanın başına bir etiket eklenir ki sonunda onlar da bulunup kaldırılsın.
 */
export async function buildImage() {
  const dockerfile = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8").replace(/^FROM .*$/gm, `$&\nLABEL ${LABEL}`);
  const limits = ["--memory", "3g", "--memory-swap", "3g", "--cpu-period", "100000", "--cpu-quota", "200000"];
  await must(["build", "--quiet", "--force-rm", ...limits, "--tag", IMAGE, "--file", "-", "."], { env: { DOCKER_BUILDKIT: "0" }, timeout: 900_000, input: dockerfile });
}

export async function openNetwork() {
  await must(["network", "create", "--label", LABEL, NETWORK]);
}

export async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => probe.once("listening", resolve));
  const address = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return typeof address === "object" && address ? address.port : 0;
}

type Container = { image: string; port: number; env?: Record<string, string>; options?: string[]; command?: string[] };

/** Arka planda çalışan kap; iç bağlantı noktası bu bilgisayarın boş bir noktasında açılır. */
export async function startContainer(name: string, { image, port: inside, env = {}, options = [], command = [] }: Container) {
  const id = PREFIX + name;
  const port = await freePort();
  await must(["run", "--detach", "--name", id, "--label", LABEL, "--network", NETWORK, "--publish", `127.0.0.1:${port}:${inside}`, ...LIMITS, ...Object.keys(env).flatMap((key) => ["--env", key]), ...options, image, ...command], { env });
  return {
    id,
    port,
    exec: (...command: string[]) => must(["exec", id, ...command]),
    logs: async () => (await docker(["logs", id])).out,
    signal: (name: string) => must(["kill", "--signal", name, id]),
    restart: () => must(["restart", id]),
    remove: () => must(["rm", "--force", "--volumes", id]),
    /** Kap kapanana kadar bekler, sürecin çıkış kodunu verir. */
    exitCode: async () => Number(await must(["wait", id], { timeout: 30_000 })),
    startedAt: () => must(["inspect", "--format", "{{.State.StartedAt}} {{.RestartCount}}", id]),
  };
}
export type RunningContainer = Awaited<ReturnType<typeof startContainer>>;

/** Provanın bütün kapları, ağı ve imajları. Etiketi taşımayan hiçbir şeye dokunmaz. */
export async function cleanUp() {
  const mine = async (kind: string[], format: string) => (await must([...kind, "--filter", `label=${LABEL}`, "--format", format])).split("\n").filter(Boolean);
  const containers = (await mine(["ps", "--all"], "{{.Names}}")).filter((name) => name.startsWith(PREFIX));
  if (containers.length > 0) await must(["rm", "--force", "--volumes", ...containers]);
  if ((await mine(["network", "ls"], "{{.Name}}")).includes(NETWORK)) await must(["network", "rm", NETWORK]);
  const images = new Set(await mine(["image", "ls", "--all"], "{{.ID}}"));
  if (images.size > 0) await must(["image", "rm", "--force", ...images]);
}
