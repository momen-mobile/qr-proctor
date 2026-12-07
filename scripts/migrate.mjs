import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { loadLocalEnv } from "./env.mjs";

loadLocalEnv();

const { Client } = pg;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

const dir = join(process.cwd(), "migrations");
const files = readdirSync(dir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

const client = new Client({ connectionString });
await client.connect();
try {
  for (const file of files) {
    const sql = readFileSync(join(dir, file), "utf8");
    process.stdout.write(`Applying ${file} ... `);
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("COMMIT");
      console.log("ok");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }
  }
  console.log("All migrations applied.");
} finally {
  await client.end();
}
