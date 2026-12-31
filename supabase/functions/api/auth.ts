// ============================================================
// ログイン確認 (共通パスコード + 署名付きトークン)
//
// 権限は 2 段階:
//   staff ... 打刻端末・店舗スタッフ用。個人情報と個人別の給与は見られない
//   admin ... 管理者用。すべての操作ができる
//
// Supabase の Edge Function Secrets に次の 3 つを設定する。
//   AUTH_SECRET          署名用のランダム文字列 (32 文字以上)
//   AUTH_STAFF_PASSCODE  スタッフ用パスコード (12 文字以上)
//   AUTH_ADMIN_PASSCODE  管理者用パスコード (12 文字以上、スタッフ用と別の値)
// 未設定・短すぎる場合は、誰も通さない (全リクエストを拒否する)。
//
// パスコードを変更すると、そのパスコードで発行済みのトークンはすべて無効になる。
// ============================================================
export type Role = "staff" | "admin";

export interface AuthConfig {
  secret: string;
  passcodes: Record<Role, string>;
}

const TTL_SEC: Record<Role, number> = {
  staff: 90 * 24 * 3600, // 打刻端末は毎日入力し直さなくてよいように長め
  admin: 12 * 3600,
};

const FAIL_DELAY_MS = 1000;

/** ログインなしで呼べるアクション (authLogin はルーター側で処理する) */
const PUBLIC_ACTIONS = new Set(["__ping__"]);

/** 個人情報・個人別の給与を読み書きするアクション */
const ADMIN_ACTIONS = new Set([
  "register",
  "getUser",
  "updateUser",
  "deleteUser",
  "listUsersDetail",
  "getAttendanceSummary",
]);

export function loadAuthConfig(env: (k: string) => string | undefined): AuthConfig | null {
  const secret = env("AUTH_SECRET") || "";
  const staff = env("AUTH_STAFF_PASSCODE") || "";
  const admin = env("AUTH_ADMIN_PASSCODE") || "";
  if (secret.length < 32 || staff.length < 12 || admin.length < 12 || staff === admin) return null;
  return { secret, passcodes: { staff, admin } };
}

const enc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/** 長さの等しい 16 進文字列どうしの定数時間比較 */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// パスコードを署名対象に含めることで、変更時に旧トークンが無効になる
function signature(cfg: AuthConfig, role: Role, exp: string): Promise<string> {
  return hmac(cfg.secret, `token|${role}|${exp}|${cfg.passcodes[role]}`);
}

export async function login(cfg: AuthConfig | null, passcode: string, nowMs = Date.now()) {
  if (!cfg) return { success: false, code: "AUTH_NOT_CONFIGURED", message: "Auth is not configured" };
  const given = await hmac(cfg.secret, "pass|" + passcode);
  for (const role of ["admin", "staff"] as Role[]) {
    if (sameHex(given, await hmac(cfg.secret, "pass|" + cfg.passcodes[role]))) {
      const exp = String(Math.floor(nowMs / 1000) + TTL_SEC[role]);
      return { success: true, role, token: `${role}.${exp}.${await signature(cfg, role, exp)}` };
    }
  }
  await new Promise((r) => setTimeout(r, FAIL_DELAY_MS));
  return { success: false, code: "BAD_PASSCODE", message: "Wrong passcode" };
}

export async function verifyToken(
  cfg: AuthConfig | null, token: string, nowMs = Date.now(),
): Promise<Role | null> {
  if (!cfg) return null;
  const m = /^(staff|admin)\.(\d{1,12})\.([0-9a-f]{64})$/.exec(token);
  if (!m) return null;
  const role = m[1] as Role;
  if (!sameHex(m[3], await signature(cfg, role, m[2]))) return null;
  return Number(m[2]) * 1000 > nowMs ? role : null;
}

/** 実行してよければ null、だめなら返すべきエラーを返す */
export function denyReason(action: string, role: Role | null) {
  if (PUBLIC_ACTIONS.has(action)) return null;
  if (!role) return { success: false, code: "AUTH_REQUIRED", message: "Login required" };
  if (ADMIN_ACTIONS.has(action) && role !== "admin") {
    return { success: false, code: "ADMIN_REQUIRED", message: "Admin login required" };
  }
  return null;
}
