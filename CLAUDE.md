# ベトナム勤怠・店舗管理

構成と運用の詳細は `setup.txt`、脆弱性の監視は `security/README.md`。

## 構成
- 画面: ビルドなしの静的 PWA（`index.html` / `app.js` / `styles.css` / `service_worker.js`）。`main` に入ると、そのまま店の画面に出る。
- サーバー: Supabase Edge Function `supabase/functions/api`。`{ action, ... }` を POST する。
- 転記: `SyncScript.gs`（Google Apps Script）が 1 時間ごとに `sheet-export` を呼ぶ。渡す列は `sheet-export/handler.ts` の許可リストだけ。
- DB: Supabase Postgres。列名は camelCase なので、SQL では引用符が要る。日付は text、時刻はベトナム時間。
- `Code.gs` / `BackupScript.gs` は旧版の参照用。

## 約束
- 本番への書き込み（デプロイ、SQL、Secrets、設定、`main` へのマージ）は、内容と戻し方を示して黒木の OK を取ってから行う。反映はベトナム時間 01:00〜08:00 を目安にする。
- 鍵・個人情報・シートの URL・監視の数字を、コード、PR、Issue、コミット文に書かない。
- 動作確認で本番の `record` や `register` を呼ばない。
- 表と列は許可リストで返す。`innerHTML` に値を入れるときは `escapeHtml` を通す。
- `app.js` / `styles.css` / `index.html` を変えたら `service_worker.js` の `CACHE_NAME` を上げる。
- 表示文は `app.js` のベトナム語と日本語の両方に足す。

## テスト
```sh
node --check app.js
deno check supabase/functions/*/index.ts
node --experimental-strip-types --test supabase/functions/sheet-export/handler_test.ts
node tests/smoke.mjs   # playwright が要る。API はダミー
```

## リリース
順番は DB → Edge Function → 画面。後の段が前の段に依存するため、逆にしない。
1. DB: `supabase/migrations/` に SQL を足し、戻す SQL も用意してから適用する。
2. Edge Function: 置き換える前に、いまのソースを控える。リポジトリの実物のファイルを配置する（URL からの import にしない）。
3. 画面: PR を `main` にマージする。端末は 1 回読み込み直す。

戻し方は、画面はマージの revert、Edge Function は控えたソースの再配置、DB は用意した SQL。
