"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { formatMoney } from "@/lib/products/display";
import { parseUnitPriceInput } from "@/lib/products/unit-price";
import { applyStockMovement } from "./actions";

type Props = {
  productId: string;
  skuCode: string;
  productName: string;
  /** 現在の評価単価（入庫ダイアログで参考表示） */
  unitPrice?: number | null;
  /** 入庫ダイアログに仕入単価欄を出すか（仕入在庫のみ） */
  allowUnitPrice?: boolean;
};

export function ProductStockRowActions({
  productId,
  skuCode,
  productName,
  unitPrice = null,
  allowUnitPrice = false,
}: Props) {
  const router = useRouter();
  const dialogTitleId = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"in" | "out">("in");
  const [qty, setQty] = useState("");
  const [memo, setMemo] = useState("");
  const [price, setPrice] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  function openModal(k: "in" | "out") {
    setKind(k);
    setQty("");
    setMemo("");
    setPrice("");
    setMsg(null);
    setOpen(true);
  }

  function submit() {
    const normalized = qty.replace(/,/g, "").trim();
    const n = Number(normalized);
    if (!Number.isFinite(n) || n <= 0) {
      setMsg("正の数を入力してください。");
      return;
    }
    let unit: number | null = null;
    if (kind === "in" && allowUnitPrice) {
      const parsed = parseUnitPriceInput(price);
      if ("error" in parsed) {
        setMsg(parsed.error);
        return;
      }
      unit = parsed.value;
    }
    setMsg(null);
    startTransition(async () => {
      try {
        const r = await applyStockMovement(productId, kind, n, memo, unit);
        if ("error" in r) {
          const text = r.error?.trim?.() ? r.error : "エラー内容が取得できませんでした（サーバーログを確認してください）。";
          console.error("[ProductStockRowActions] applyStockMovement error branch", r);
          setMsg(text);
          return;
        }
        setOpen(false);
        router.refresh();
      } catch (e) {
        console.error("[ProductStockRowActions] applyStockMovement threw", e);
        setMsg(
          e instanceof Error ? e.message : `予期しないエラー: ${String(e)}`,
        );
      }
    });
  }

  const title = kind === "in" ? "入庫" : "出庫";

  return (
    <>
      <div className="flex flex-wrap justify-end gap-1.5">
        <button
          type="button"
          onClick={() => openModal("in")}
          className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
        >
          入庫
        </button>
        <button
          type="button"
          onClick={() => openModal("out")}
          className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
        >
          出庫
        </button>
      </div>

      {open ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="閉じる"
            onClick={() => setOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={dialogTitleId}
            className="relative z-10 w-full max-w-md rounded-xl border border-[var(--border)] bg-white p-5 shadow-xl"
          >
            <h2 id={dialogTitleId} className="text-lg font-semibold text-slate-900">
              {title}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-mono text-xs">{skuCode}</span>
              <span className="mx-1">·</span>
              {productName}
            </p>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              数量
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="例: 10"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </label>
            {kind === "in" && allowUnitPrice ? (
              <label className="mt-3 block text-sm font-medium text-slate-700">
                仕入単価（税抜・任意）
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-sm text-slate-500">¥</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="例: 24.3"
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  />
                </div>
                <span className="mt-1 block text-xs font-normal text-slate-500">
                  入力するとこの単価で評価単価を更新します。空欄なら変更しません
                  {unitPrice !== null ? `（現在 ¥${formatMoney(unitPrice)}）` : ""}。
                </span>
              </label>
            ) : null}
            <label className="mt-3 block text-sm font-medium text-slate-700">
              備考（メモ）
              <textarea
                rows={3}
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="例: 入荷理由、担当者メモなど"
                className="mt-1 w-full resize-y rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
              />
            </label>
            {msg ? (
              <p className="mt-2 text-sm text-red-600" role="alert">
                {msg}
              </p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={submit}
                className="rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-50"
              >
                {pending ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
