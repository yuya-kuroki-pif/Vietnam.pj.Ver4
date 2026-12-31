import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { EXPORT_COLUMNS, handle } from "./handler.ts";

const KEY = "k".repeat(32);
const req = (key: string | null, body: unknown = { table: "stores" }, method = "POST") =>
  new Request("https://example.test/", {
    method,
    headers: key === null ? {} : { "x-sync-key": key },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
const never = () => Promise.reject(new Error("DB を呼んではいけない"));

test("鍵がない・違う・サーバー側が未登録なら 403", async () => {
  assert.equal((await handle(req(null), KEY, never)).status, 403);
  assert.equal((await handle(req("x".repeat(32)), KEY, never)).status, 403);
  assert.equal((await handle(req(""), "", never)).status, 403);
  assert.equal((await handle(req("short"), "short", never)).status, 403);
});

test("表に無い名前は 400、POST 以外は 405", async () => {
  for (const table of ["yoyaku_reservations", "constructor", ""]) {
    assert.equal((await handle(req(KEY, { table }), KEY, never)).status, 400);
  }
  assert.equal((await handle(req(KEY, null, "GET"), KEY, never)).status, 405);
});

test("1000 行を超えても全件返す", async () => {
  const all = Array.from({ length: 2300 }, (_, id) => ({ id }));
  const res = await handle(req(KEY), KEY, (_t, _c, a, b) => Promise.resolve(all.slice(a, b + 1)));
  assert.equal((await res.json()).rows.length, 2300);
});

test("DB の失敗は 500 で返し、詳細は出さない", async () => {
  const res = await handle(req(KEY), KEY, () => Promise.reject(new Error("secret detail")));
  assert.equal(res.status, 500);
  assert.ok(!(await res.text()).includes("secret detail"));
});

test("SyncScript.gs の列は、渡さない列を除いてすべて返す", () => {
  const src = readFileSync(new URL("../../../SyncScript.gs", import.meta.url), "utf8");
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(src, ctx);
  const withheld = ["passwordHash", "idNumber", "bankName", "bankBranch", "bankAccount"];
  const tables = ctx.TABLES as { table: string; cols: string[] }[];
  assert.equal(tables.length, Object.keys(EXPORT_COLUMNS).length);
  for (const { table, cols } of tables) {
    const missing = [...cols].filter((c) => !EXPORT_COLUMNS[table].includes(c));
    assert.deepEqual(missing, table === "users" ? withheld : [], table);
  }
});
