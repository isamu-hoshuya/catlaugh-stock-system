"use client";

import { useEffect, useMemo, useState } from "react";
import type { ProductRow, ProductScope } from "@/lib/products/types";
import { todayIsoDateInTokyo } from "@/lib/datetime";
import {
  evaluationUnitPrice,
  formatMoney,
  formatQuantity,
  isReorderAlertForStock,
  labelStatus,
  lineValueYenForStock,
} from "@/lib/products/display";
import { filterProductsByQuery } from "@/lib/products/search";
import { getInventoryAsOf } from "./actions";
import { DeleteProductButton } from "./delete-product-button";
import { NewProductModal } from "./new-product-modal";
import { ProductHistoryModal } from "./product-history-modal";
import { ProductStockRowActions } from "./product-stock-row-actions";
import { UnitPriceCell } from "./unit-price-cell";

type Props = {
  rows: ProductRow[];
  scope: ProductScope;
  scopeLabel: string;
};

export function ProductsSearchPanel({ rows, scope, scopeLabel }: Props) {
  const [query, setQuery] = useState("");
  const [asOfDate, setAsOfDate] = useState(todayIsoDateInTokyo);
  const [snapshotStocks, setSnapshotStocks] = useState<Record<string, number> | null>(null);
  const [snapshotLoading, setSnapshotLoading] = useState(false);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterProductsByQuery(rows, query),
    [rows, query],
  );

  const hasQuery = query.trim().length > 0;
  const noMatches = hasQuery && filtered.length === 0;

  const effectiveAsOf = useMemo(() => {
    const t = todayIsoDateInTokyo();
    return asOfDate > t ? t : asOfDate;
  }, [asOfDate]);

  const isFutureDateSelected = useMemo(() => {
    return asOfDate > todayIsoDateInTokyo();
  }, [asOfDate]);

  const productIdsKey = useMemo(
    () =>
      rows
        .map((r) => r.id)
        .sort()
        .join(","),
    [rows],
  );

  useEffect(() => {
    if (rows.length === 0) {
      setSnapshotStocks({});
      setSnapshotError(null);
      setSnapshotLoading(false);
      return;
    }

    let cancelled = false;
    (async () => {
      setSnapshotLoading(true);
      setSnapshotError(null);
      const r = await getInventoryAsOf(scope, effectiveAsOf);
      if (cancelled) return;
      if ("error" in r) {
        setSnapshotError(r.error);
        setSnapshotStocks(null);
      } else {
        setSnapshotStocks(r.stocks);
      }
      setSnapshotLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [scope, effectiveAsOf, productIdsKey, rows.length]);

  const totalInventoryYen = useMemo(() => {
    if (!snapshotStocks) return 0;
    return filtered.reduce((sum, p) => {
      const unit = evaluationUnitPrice(p);
      if (unit === null) return sum;
      const s = snapshotStocks[p.id];
      if (s === undefined) return sum;
      return sum + s * unit;
    }, 0);
  }, [filtered, snapshotStocks]);

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end lg:justify-between">
          <label className="block min-w-0 flex-1 sm:max-w-md">
            <span className="mb-1 block text-xs font-medium text-slate-600">商品検索</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="管理コード・商品名の一部で絞り込み"
              autoComplete="off"
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
            />
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:gap-3">
            <label className="block shrink-0">
              <span className="mb-1 block text-xs font-medium text-slate-600">
                棚卸・基準日（在庫の時点）
              </span>
              <input
                type="date"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
                className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </label>
            <div className="shrink-0 pb-0.5">
              <NewProductModal scope={scope} />
            </div>
          </div>
        </div>
        {isFutureDateSelected ? (
          <p className="mt-2 text-xs text-amber-800">
            ※ 今日より後の日付は、在庫計算では本日（東京）までとして扱います。
          </p>
        ) : null}
      </div>

      <div className="hidden print:mb-3 print:block">
        <h2 className="text-base font-semibold text-slate-900">{scopeLabel} 棚卸一覧</h2>
        <p className="text-sm text-slate-700">
          基準日（東京）: <strong>{effectiveAsOf}</strong>
          {snapshotLoading ? "（計算中…）" : null}
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm print:break-inside-avoid">
        <div className="flex flex-col gap-3 border-b border-[var(--border)] px-4 py-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-medium text-[var(--foreground)]">{scopeLabel}</p>
            <p className="text-xs text-[var(--muted)]">
              {hasQuery ? (
                <>
                  表示 {filtered.length} 件 / 全 {rows.length} 件
                </>
              ) : (
                <>{rows.length} 件</>
              )}
              <span className="print:hidden">
                {" "}
                · 基準日 {effectiveAsOf}
                {snapshotLoading ? "（再計算中）" : null}
              </span>
            </p>
          </div>
          {!noMatches && filtered.length > 0 ? (
            <div className="rounded-lg bg-slate-50 px-4 py-2 text-right ring-1 ring-slate-200/80 print:bg-white print:ring-0">
              <p className="text-xs font-medium text-slate-500">
                在庫合計金額（表示中・基準日の在庫×単価）
              </p>
              <p className="text-lg font-semibold tabular-nums text-slate-900">
                {snapshotLoading ? "…" : `¥${formatMoney(totalInventoryYen)}`}
              </p>
            </div>
          ) : null}
        </div>

        {snapshotError ? (
          <p className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-800" role="alert">
            基準日在庫の計算に失敗しました: {snapshotError}
          </p>
        ) : null}

        {noMatches ? (
          <p className="px-4 py-10 text-center text-sm text-slate-600">
            該当する商品が見つかりません
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead className="bg-slate-50 text-xs font-medium uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">管理コード</th>
                  <th className="px-4 py-3">商品名</th>
                  <th className="px-4 py-3">ステータス</th>
                  <th className="px-4 py-3 text-right">
                    <span className="block">在庫数</span>
                    <span className="mt-0.5 block text-[10px] font-normal normal-case text-slate-500">
                      {effectiveAsOf} 時点
                    </span>
                  </th>
                  <th className="px-4 py-3 text-right">発注点</th>
                  <th className="px-4 py-3 text-right">
                    <span className="block">評価単価</span>
                    {scope === "purchase" ? (
                      <span className="mt-0.5 block text-[10px] font-normal normal-case text-slate-500 print:hidden">
                        税抜・クリックで編集
                      </span>
                    ) : null}
                  </th>
                  <th className="px-4 py-3 text-right">在庫金額</th>
                  <th className="px-4 py-3 text-right print:hidden">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filtered.map((p) => {
                  const stockNum =
                    snapshotStocks !== null &&
                    Object.prototype.hasOwnProperty.call(snapshotStocks, p.id)
                      ? snapshotStocks[p.id]
                      : null;
                  const alert =
                    stockNum !== null ? isReorderAlertForStock(p, stockNum) : false;
                  const unit = evaluationUnitPrice(p);
                  const lineYen =
                    stockNum !== null ? lineValueYenForStock(stockNum, unit) : null;

                  return (
                    <tr
                      key={p.id}
                      className={
                        alert
                          ? "bg-red-50/90 hover:bg-red-100/80"
                          : "hover:bg-slate-50/80"
                      }
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs">
                        {p.sku_code}
                      </td>
                      <td className="max-w-[280px] px-4 py-3 whitespace-pre-wrap text-slate-800">
                        {p.name}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={
                            p.status === "active"
                              ? "inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800"
                              : "inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
                          }
                        >
                          {labelStatus(p.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <div className="flex items-center justify-end gap-2">
                          {alert ? (
                            <span
                              className="shrink-0 rounded-md bg-red-200 px-1.5 py-0.5 text-[10px] font-semibold text-red-900"
                              title="発注アラート（基準日在庫が発注点以下）"
                            >
                              発注
                            </span>
                          ) : null}
                          <span
                            className={`font-medium ${
                              alert ? "text-red-600" : "text-slate-800"
                            }`}
                          >
                            {snapshotStocks === null && snapshotLoading
                              ? "…"
                              : stockNum !== null
                                ? formatQuantity(stockNum)
                                : "—"}
                          </span>
                        </div>
                      </td>
                      <td
                        className={`px-4 py-3 text-right tabular-nums ${
                          alert ? "text-red-600" : ""
                        }`}
                      >
                        {p.reorder_point === null ? "—" : formatQuantity(p.reorder_point)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        <UnitPriceCell
                          productId={p.id}
                          productName={p.name}
                          unitPrice={unit}
                          editable={scope === "purchase"}
                        />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-medium text-slate-800">
                        {snapshotStocks === null && snapshotLoading
                          ? "…"
                          : lineYen === null
                            ? "—"
                            : `¥${formatMoney(lineYen)}`}
                      </td>
                      <td className="px-4 py-3 text-right align-middle print:hidden">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <ProductStockRowActions
                            productId={p.id}
                            skuCode={p.sku_code}
                            productName={p.name}
                            unitPrice={unit}
                            allowUnitPrice={scope === "purchase"}
                          />
                          <ProductHistoryModal
                            productId={p.id}
                            skuCode={p.sku_code}
                            productName={p.name}
                          />
                          <DeleteProductButton
                            productId={p.id}
                            skuCode={p.sku_code}
                            productName={p.name}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
