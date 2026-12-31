// 控えのスプレッドシート (SyncScript.gs) へ渡す表と列。ここに無い表・列は返さない。
// 口座・身分証番号・パスワードの列は渡さない (シート側では空欄になる)。
export const EXPORT_COLUMNS: Record<string, readonly string[]> = {
  users: [
    "id", "name", "email", "createdAt", "role", "phone", "birthDate", "gender",
    "address", "hireDate", "emergencyContact", "hourlyRate", "dailyRate", "store",
    "salaryForm", "salary", "transportationExpenses", "parkingFee",
    "distanceFromStoreKm", "storeLocation", "socialInsuranceRate",
    "socialInsurance", "otherAllowance", "allowanceNote",
  ],
  attendance: ["id", "userId", "type", "timestamp", "date", "name", "role", "store"],
  shifts: [
    "id", "userId", "userName", "date", "startTime", "endTime", "note", "createdAt",
    "store", "position",
  ],
  shift_patterns: ["id", "name", "startTime", "endTime", "color"],
  purchases: [
    "id", "store", "date", "vendor", "productName", "specification", "category",
    "unitPrice", "quantity", "taxRate", "paymentMethod", "method", "note",
    "createdAt", "paymentStatus",
  ],
  petty_cash: [
    "id", "store", "date", "type", "category", "subCategory", "productName", "amount",
    "taxRate", "paymentMethod", "vendor", "taxCode", "note", "createdAt", "unitPrice",
    "quantity",
  ],
  stores: ["id", "name", "address", "phone", "note", "createdAt"],
  vendors: ["id", "name", "taxCode", "address", "phone", "note", "createdAt"],
  daily_sales: [
    "id", "store", "date", "foodSales", "drinkSales", "otherSales", "customers", "note",
    "createdAt", "totalSalesIncl", "totalSalesExcl", "foodSalesIncl", "foodSalesExcl",
    "drinkSalesIncl", "drinkSalesExcl", "paymentCash", "paymentQr", "paymentCard",
    "discountAmount", "depositAmount", "pettyCashAmount",
  ],
  monthly_targets: [
    "id", "store", "yearMonth", "foodSalesTarget", "drinkSalesTarget", "otherSalesTarget",
    "foodCostRatioTarget", "drinkCostRatioTarget", "laborCostRatioTarget",
    "monthlyLaborCost", "note", "createdAt",
  ],
  locations: ["id", "store", "name", "sortOrder", "createdAt"],
  inventory_items: [
    "id", "store", "category", "productName", "unit", "lastUnitPrice", "lastVendor",
    "archived", "createdAt", "updatedAt", "lastPurchaseDate",
  ],
  stocktakes: [
    "id", "store", "location", "yearMonth", "itemId", "category", "productName", "unit",
    "vendor", "unitPrice", "quantity", "amount", "note", "createdAt", "updatedAt",
  ],
};

export const MIN_KEY_LENGTH = 32;
const PAGE = 1000;

export type Row = Record<string, unknown>;
export type FetchPage = (
  table: string,
  columns: readonly string[],
  from: number,
  to: number,
) => Promise<Row[]>;

async function digest(value: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
}

export async function keyMatches(given: string, expected: string): Promise<boolean> {
  if (expected.length < MIN_KEY_LENGTH) return false; // 未登録・短すぎる鍵なら全拒否
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function handle(
  req: Request,
  syncKey: string,
  fetchPage: FetchPage,
): Promise<Response> {
  const fail = (status: number, message: string) =>
    Response.json({ success: false, message }, { status });

  if (req.method !== "POST") return fail(405, "method not allowed");
  if (!(await keyMatches(req.headers.get("x-sync-key") ?? "", syncKey))) {
    return fail(403, "forbidden");
  }

  let table = "";
  try {
    const body = await req.json();
    table = String(body?.table ?? "");
  } catch {
    return fail(400, "bad json");
  }
  if (!Object.hasOwn(EXPORT_COLUMNS, table)) return fail(400, "bad table");

  try {
    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = await fetchPage(table, EXPORT_COLUMNS[table], from, from + PAGE - 1);
      rows.push(...page);
      if (page.length < PAGE) break;
    }
    return Response.json({ success: true, rows });
  } catch (err) {
    console.error("sheet-export", table, err);
    return fail(500, "export failed");
  }
}
