"use client";

import { useEffect, useId, useState, useTransition } from "react";
import type { StockMovementRow } from "@/lib/products/types";
import { listStockMovementsForProduct } from "./actions";

type Props = {
  productId: string;
  skuCode: string;
  productName: string;
};

function formatQty(n: number): string {
  return new Intl.NumberFormat("ja-JP").format(n);
}

export function ProductHistoryModal({ productId, skuCode, productName }: Props) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<StockMovementRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function handleOpen() {
    setOpen(true);
    setErr(null);
    setRows([]);
    setLoading(true);
    startTransition(async () => {
      const r = await listStockMovementsForProduct(productId);
      setLoading(false);
      if ("error" in r) {
        setErr(r.error);
        return;
      }
      setRows(r.data);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        履歴
      </button>

      {open ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="閉じる"
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="relative z-10 flex max-h-[85vh] w-full max-w-2xl flex-col rounded-xl border border-[var(--border)] bg-white shadow-xl"
          >
            <div className="border-b border-[var(--border)] px-5 py-4">
              <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                入出庫履歴
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                <span className="font-mono text-xs">{skuCode}</span>
                <span className="mx-1">·</span>
                {productName}
              </p>
            </div>
            <div className="min-h-[120px] flex-1 overflow-auto px-5 py-3">
              {loading ? (
                <p className="text-sm text-slate-500">読み込み中…</p>
              ) : null}
              {err ? (
                <p className="text-sm text-red-600" role="alert">
                  {err}
                </p>
              ) : null}
              {!loading && !err && rows.length === 0 ? (
                <p className="text-sm text-slate-500">まだ入出庫履歴がありません。</p>
              ) : null}
              {rows.length > 0 ? (
                <table className="w-full text-left text-sm">
                  <thead className="sticky top-0 bg-white text-xs font-medium uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">計上日</th>
                      <th className="py-2 pr-3 text-right">入庫</th>
                      <th className="py-2 pr-3 text-right">出庫</th>
                      <th className="py-2 pr-3 text-right">仕入単価</th>
                      <th className="py-2 pr-3">備考</th>
                      <th className="py-2 text-right">記録日時</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((m) => (
                      <tr key={m.id} className="text-slate-800">
                        <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                          {m.movement_date}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-emerald-700">
                          {Number(m.quantity_in) > 0 ? formatQty(Number(m.quantity_in)) : "—"}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-amber-800">
                          {Number(m.quantity_out) > 0 ? formatQty(Number(m.quantity_out)) : "—"}
                        </td>
                        <td className="py-2 pr-3 text-right tabular-nums text-slate-700">
                          {m.unit_price === null || m.unit_price === undefined
                            ? "—"
                            : `¥${formatQty(Number(m.unit_price))}`}
                        </td>
                        <td className="max-w-[min(20rem,40vw)] break-words py-2 pr-3 text-slate-600">
                          {m.note ?? "—"}
                        </td>
                        <td className="py-2 text-right text-xs text-slate-500 whitespace-nowrap">
                          {new Date(m.created_at).toLocaleString("ja-JP")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </div>
            <div className="border-t border-[var(--border)] px-5 py-3 text-right">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
