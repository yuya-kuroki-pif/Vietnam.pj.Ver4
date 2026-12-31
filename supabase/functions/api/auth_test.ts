// 実行: deno test supabase/functions/api/auth_test.ts
import { denyReason, loadAuthConfig, login, verifyToken } from "./auth.ts";

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}
const base: Record<string, string> = {
  AUTH_SECRET: "x".repeat(40),
  AUTH_STAFF_PASSCODE: "staff-passcode-1",
  AUTH_ADMIN_PASSCODE: "admin-passcode-1",
};
const conf = (over: Record<string, string> = {}) => {
  const e = { ...base, ...over };
  return loadAuthConfig((k) => e[k]);
};

Deno.test("設定が不足・短い・同一なら全員拒否", async () => {
  const bad: Record<string, string>[] = [
    { AUTH_SECRET: "" }, { AUTH_STAFF_PASSCODE: "short" }, { AUTH_ADMIN_PASSCODE: "" },
    { AUTH_ADMIN_PASSCODE: base.AUTH_STAFF_PASSCODE },
  ];
  for (const over of bad) assert(conf(over) === null, JSON.stringify(over));
  assert(!(await login(null, "")).success, "login");
  assert((await verifyToken(null, "staff.1.x")) === null, "verify");
});

Deno.test("ログインで権限に応じたトークンが出る", async () => {
  const cfg = conf()!;
  for (const role of ["staff", "admin"] as const) {
    const r = await login(cfg, cfg.passcodes[role]);
    assert(r.success && (await verifyToken(cfg, r.token!)) === role, role);
  }
  assert(!(await login(cfg, "wrong")).success, "wrong");
  assert(!(await login(cfg, "")).success, "empty");
});

Deno.test("改ざん・期限切れ・パスコード変更後のトークンは無効", async () => {
  const cfg = conf()!;
  const tok = (await login(cfg, base.AUTH_STAFF_PASSCODE)).token!;
  assert((await verifyToken(cfg, tok.replace("staff", "admin"))) === null, "昇格");
  const [r, exp, sig] = tok.split(".");
  assert((await verifyToken(cfg, `${r}.${Number(exp) + 1}.${sig}`)) === null, "期限延長");
  assert((await verifyToken(cfg, tok, Date.now() + 91 * 86400e3)) === null, "期限切れ");
  assert((await verifyToken(conf({ AUTH_STAFF_PASSCODE: "staff-passcode-2" }), tok)) === null, "変更後");
  assert((await verifyToken(cfg, "")) === null, "空");
});

Deno.test("アクションごとの権限", () => {
  assert(denyReason("__ping__", null) === null, "ping");
  assert(denyReason("record", null)?.code === "AUTH_REQUIRED", "record 未ログイン");
  assert(denyReason("record", "staff") === null, "record staff");
  assert(denyReason("getUser", "staff")?.code === "ADMIN_REQUIRED", "getUser staff");
  assert(denyReason("getUser", "admin") === null, "getUser admin");
  assert(denyReason("unknown", null)?.code === "AUTH_REQUIRED", "unknown");
});
