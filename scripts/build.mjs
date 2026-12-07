import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const required = [
  "package.json",
  "edgeone.json",
  "public/index.html",
  "public/checkin.html",
  "public/assets/app.js",
  "public/assets/checkin.js",
  "public/assets/qrcode.min.js",
  "public/assets/styles.css",
  "functions/api/auth/login.js",
  "lib/db.mjs",
  "lib/security.mjs",
  "lib/services.mjs",
  "migrations/001_neon_postgres_schema.sql",
];

const missing = required.filter((file) => !existsSync(join(root, file)));
if (missing.length) {
  console.error("Missing required project files:");
  for (const file of missing) console.error(` - ${file}`);
  process.exit(1);
}

function walk(dir) {
  const output = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) output.push(...walk(full));
    else output.push(full);
  }
  return output;
}

const publicFiles = walk(join(root, "public"));
const functionFiles = walk(join(root, "functions")).filter((f) => /\.(js|mjs)$/.test(f));
const publicBytes = publicFiles.reduce((sum, file) => sum + statSync(file).size, 0);

for (const file of publicFiles) {
  const text = readFileSync(file, "utf8");
  if (/postgres(ql)?:\/\/[^\s"'`]+/i.test(text)) {
    console.error(`Refusing to build: database URL found in public file ${file}`);
    process.exit(1);
  }
}

console.log("EdgeOne Pages build check passed.");
console.log(`Static files: ${publicFiles.length} (${(publicBytes / 1024).toFixed(1)} KB)`);
console.log(`Page functions: ${functionFiles.length}`);
