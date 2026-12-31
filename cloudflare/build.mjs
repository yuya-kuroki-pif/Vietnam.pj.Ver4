// Cloudflare に配信するファイルだけを dist/ に集める。
// リポジトリ全体を配信すると、バックエンドのコードや記録まで公開されてしまうため、
// ここに書いたものだけを対象にする。
//   node cloudflare/build.mjs
//   API_URL=https://<別プロジェクト>.supabase.co/functions/v1/api node cloudflare/build.mjs
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const dist = join(root, "dist");
const FILES = [
  "index.html", "styles.css", "app.js", "service_worker.js", "manifest.json", "ROBATANARU.png",
];

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
for (const f of FILES) cpSync(join(root, f), join(dist, f));
for (const f of ["_headers", "_redirects"]) cpSync(join(import.meta.dirname, f), join(dist, f));

// 接続先の API を差し替える (指定がなければ現行と同じ Supabase)
if (process.env.API_URL) {
  const api = new URL(process.env.API_URL);
  const replaceOnce = (file, re, to) => {
    const src = readFileSync(join(dist, file), "utf8");
    if (!re.test(src)) throw new Error(`${file}: 差し替え対象が見つかりません`);
    writeFileSync(join(dist, file), src.replace(re, () => to));
  };
  replaceOnce("app.js", /const API_URL = "[^"]+";/, `const API_URL = ${JSON.stringify(api.href)};`);
  replaceOnce("index.html", /https:\/\/[a-z0-9]+\.supabase\.co/, api.origin);
}
console.log(`dist: ${FILES.length} files, API = ${process.env.API_URL || "現行"}`);
