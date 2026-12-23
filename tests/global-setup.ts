import { prepareDatabase } from "../src/server/db/client.ts";
import { createDatabase, databaseUrl, onServer, TEMPLATE } from "./postgres.ts";

/** Test veritabanlarını siler; yarıda kesilen bir koşudan kalanlar da gitsin diye baştan da çalışır. */
const dropTestDatabases = () =>
  onServer(async (client) => {
    const { rows } = await client.query<{ datname: string }>("select datname from pg_database where datname like 'follow\\_test\\_%'");
    for (const { datname } of rows) await client.query(`drop database if exists ${datname} with (force)`);
  });

/** Göçler bir kez, şablonda çalışır. */
export async function setup() {
  await dropTestDatabases();
  await createDatabase(TEMPLATE);
  await prepareDatabase(databaseUrl(TEMPLATE));
}

export const teardown = dropTestDatabases;
