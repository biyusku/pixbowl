import { Client } from "pg";

/** Yerel Postgres (compose.yaml). Testler bu sunucuda kendi veritabanlarını açar, var olan veritabanına dokunmaz. */
const SERVER_URL = process.env.TEST_DATABASE_URL ?? "postgres://follow:follow@127.0.0.1:5433/postgres";

/** Göçleri ve tohumu çalışmış boş veritabanı; testlerinki bundan kopyalanır. */
export const TEMPLATE = "follow_test_template";

export function databaseUrl(name: string): string {
  const url = new URL(SERVER_URL);
  url.pathname = `/${name}`;
  return url.href;
}

/** Sunucunun yönetim bağlantısında tek iş. */
export async function onServer<Result>(run: (client: Client) => Promise<Result>, url = SERVER_URL): Promise<Result> {
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
  } catch (error) {
    throw new Error("Test veritabanına bağlanılamadı. Yerelde: docker compose up -d --wait", { cause: error });
  }
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

export const createDatabase = (name: string, template = "template1") =>
  onServer((client) => client.query(`create database ${name} template ${template}`));

export const dropDatabase = (name: string) => onServer((client) => client.query(`drop database if exists ${name} with (force)`));
