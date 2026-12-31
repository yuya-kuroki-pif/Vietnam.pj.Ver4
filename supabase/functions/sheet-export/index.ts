// 控えのスプレッドシートへの転記用 (SyncScript.gs が 1 時間ごとに呼ぶ)。
// 鍵は Supabase Secrets の SYNC_KEY に置く。verify_jwt は false で配置する。
import { createClient } from "npm:@supabase/supabase-js@2";
import { handle, type Row } from "./handler.ts";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

Deno.serve((req: Request) =>
  handle(req, Deno.env.get("SYNC_KEY") ?? "", async (table, columns, from, to) => {
    const { data, error } = await supabase.from(table)
      .select(columns.join(",")).order("id").range(from, to);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as Row[];
  })
);
