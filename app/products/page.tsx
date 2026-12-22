import Link from "next/link";
import { formatMoney, formatQuantity } from "@/lib/products/display";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ProductRow, ProductScope, StockMovementWithProduct } from "@/lib/products/types";
import { MovementRowActions } from "./movement-row-actions";
import { NewProductModal } from "./new-product-modal";
import { ProductsSearchPanel } from "./products-search-panel";

/** 一覧は常に DB の最新を見る（searchParams 使用時も念のため明示） */
export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{ scope?: string | string[] }>;
};

function firstQueryParam(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  const s = Array.isArray(value) ? value[0] : value;
  return typeof s === "string" ? s.trim() : undefined;
}

function parseProductScope(raw: string | undefined): ProductScope {
  const lower = raw?.toLowerCase();
  if (lower === "retail") return "retail";
  if (lower === "purchase") return "purchase";
  return "purchase";
}

function labelScope(scope: ProductScope): string {
  return scope === "purchase" ? "仕入在庫" : "商品在庫";
}

export default async function ProductsPage({ searchParams }: Props) {
  const params = await searchParams;
  const scope = parseProductScope(firstQueryParam(params.scope));

  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("scope", scope)
    .order("sku_code", { ascending: true });

  const rows = (data ?? []) as ProductRow[];

  let recentMovements: StockMovementWithProduct[] = [];
  if (!error && rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const { data: mv } = await supabase
      .from("stock_movements")
      .select("id, product_id, movement_date, quantity_in, quantity_out, note, unit_price, created_at")
      .in("product_id", ids)
      .order("created_at", { ascending: false })
      .limit(100);
    const byId = new Map(rows.map((r) => [r.id, r]));
    recentMovements = (mv ?? []).map((m) => {
      const p = byId.get(m.product_id);
      return {
        ...m,
        sku_code: p?.sku_code ?? "—",
        name: p?.name ?? "—",
      } as StockMovementWithProduct;
    });
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <header className="mb-8 print:mb-4">
        <p className="text-sm text-[var(--muted)] print:hidden">在庫管理プロトタイプ</p>
        <h1 className="text-2xl font-semibold tracking-tight">商品一覧</h1>
        <p className="mt-1 text-sm text-[var(--muted)] print:hidden">
          仕入在庫（部材・仕入品）と商品在庫（販売商品）を切り替えて表示します。
        </p>
      </header>

      <nav
        className="print:hidden mb-6 flex flex-wrap gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] p-1 shadow-sm"
        aria-label="在庫種別"
      >
        <ScopeTab
          href="/products?scope=purchase"
          active={scope === "purchase"}
          label="仕入在庫"
        />
        <ScopeTab
          href="/products?scope=retail"
          active={scope === "retail"}
          label="商品在庫"
        />
      </nav>

      {error ? (
        <div
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="alert"
        >
          <p className="font-medium">データの取得に失敗しました</p>
          <p className="mt-1 font-mono text-xs">{error.message}</p>
          {error.code ? (
            <p className="mt-1 font-mono text-xs text-red-900">
              code: {String(error.code)}
            </p>
          ) : null}
          {error.details ? (
            <p className="mt-1 font-mono text-xs text-red-900">
              details: {error.details}
            </p>
          ) : null}
          {error.hint ? (
            <p className="mt-1 font-mono text-xs text-red-900">hint: {error.hint}</p>
          ) : null}
          <p className="mt-2 text-xs text-red-700">
            Supabase の Table Editor で RLS が有効な場合、
            <code className="rounded bg-red-100 px-1">public.products</code> に
            anon 読み取りポリシーが必要です。
          </p>
        </div>
      ) : null}

      {!error && rows.length === 0 ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <NewProductModal scope={scope} />
          </div>
          <p className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--card)] px-4 py-8 text-center text-sm text-[var(--muted)]">
            この区分の商品はまだありません。「新規アイテム登録」から追加するか、Table Editor で
            <code className="mx-1 rounded bg-slate-100 px-1">scope = {scope}</code>
            の行を追加してください。
          </p>
        </div>
      ) : null}

      {!error && rows.length > 0 ? (
        <ProductsSearchPanel rows={rows} scope={scope} scopeLabel={labelScope(scope)} />
      ) : null}

      {!error ? (
        <section className="print:hidden mt-12 border-t border-[var(--border)] pt-8">
          <h2 className="text-lg font-semibold text-slate-900">
            全商品の入出庫履歴（この区分・直近100件）
          </h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            入庫・出庫ボタンで記録した内容が、ここにも反映されます。
          </p>
          {rows.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-[var(--border)] bg-[var(--card)] px-4 py-6 text-center text-sm text-[var(--muted)]">
              商品がないため履歴はありません。
            </p>
          ) : recentMovements.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-[var(--border)] bg-[var(--card)] px-4 py-6 text-center text-sm text-[var(--muted)]">
              まだ入出庫履歴がありません。
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
              <table className="w-full min-w-[1000px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-medium uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">計上日</th>
                    <th className="px-4 py-3">管理コード</th>
                    <th className="px-4 py-3">商品名</th>
                    <th className="px-4 py-3 text-right">入庫</th>
                    <th className="px-4 py-3 text-right">出庫</th>
                    <th className="px-4 py-3 text-right">仕入単価</th>
                    <th className="px-4 py-3">備考</th>
                    <th className="px-4 py-3 text-right">記録日時</th>
                    <th className="px-4 py-3 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {recentMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-800">
                        {m.movement_date}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                        {m.sku_code}
                      </td>
                      <td className="max-w-[200px] px-4 py-3 text-slate-800">
                        {m.name}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-emerald-700">
                        {Number(m.quantity_in) > 0
                          ? formatQuantity(Number(m.quantity_in))
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-amber-800">
                        {Number(m.quantity_out) > 0
                          ? formatQuantity(Number(m.quantity_out))
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                        {m.unit_price === null || m.unit_price === undefined
                          ? "—"
                          : `¥${formatMoney(Number(m.unit_price))}`}
                      </td>
                      <td className="max-w-xs break-words px-4 py-3 text-slate-600">
                        {m.note ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right text-xs text-slate-500">
                        {new Date(m.created_at).toLocaleString("ja-JP")}
                      </td>
                      <td className="px-4 py-3">
                        <MovementRowActions movement={m} allowUnitPrice={scope === "purchase"} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}

function ScopeTab({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  return (
    <Link
      href={href}
      className={`rounded-md px-4 py-2 text-sm font-medium transition-colors ${
        active
          ? "bg-[var(--accent)] text-white shadow-sm"
          : "text-slate-600 hover:bg-slate-100"
      }`}
      prefetch={false}
    >
      {label}
    </Link>
  );
}
