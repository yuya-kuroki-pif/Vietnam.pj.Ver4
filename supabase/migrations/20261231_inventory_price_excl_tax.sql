-- 在庫マスタの前回単価 (inventory_items."lastUnitPrice") を税込から税抜に変換する。
--
-- 実行順: 先に Edge Function "api" (税抜で書き込む版) をデプロイしてから実行する。
-- 対象: 現在の単価が「最新仕入の税抜単価 × (1 + 税率)」と一致する品目だけ。
--   変換後は一致しなくなるので、再実行しても二重に割り戻さない。
--   デプロイ後の仕入で既に税抜になった品目も対象外になる。
-- 対象外: 仕入履歴が無い品目は税率が分からないため変更しない (次回の仕入登録で税抜に更新される)。
-- stocktakes (過去の棚卸記録) は変更しない。
with latest as (
  select distinct on (store, lower(trim("productName")))
    store,
    lower(trim("productName")) as key,
    "unitPrice" as excl,
    "unitPrice" * (1 + "taxRate" / 100) as incl
  from public.purchases
  where category in ('food', 'drink') and "unitPrice" > 0
  order by store, lower(trim("productName")), "createdAt" desc, id desc
)
update public.inventory_items i
set "lastUnitPrice" = l.excl
from latest l
where l.store = i.store
  and l.key = lower(trim(i."productName"))
  and l.incl > l.excl
  and abs(i."lastUnitPrice" - l.incl) <= l.incl * 0.0001;
