"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { lastFiscalYearEnd, todayIsoDateInTokyo } from "@/lib/datetime";
import { formatQuantity } from "@/lib/products/display";
import { extractMovementMemo } from "@/lib/products/movement-note";
import type { StockMovementWithProduct } from "@/lib/products/types";
import { parseUnitPriceInput } from "@/lib/products/unit-price";
import { deleteStockMovement, updateStockMovement } from "./actions";

type Props = {
  movement: StockMovementWithProduct;
  /** 仕入単価欄を出すか（仕入在庫のみ） */
  allowUnitPrice: boolean;
};

const inputClass =
  "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]";

/** 入出庫履歴1行の「修正」「削除」ボタンとダイアログ */
export function MovementRowActions({ movement: m, allowUnitPrice }: Props) {
  const router = useRouter();
  const titleId = useId();
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [date, setDate] = useState("");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [memo, setMemo] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const qtyIn = Number(m.quantity_in);
  const qtyOut = Number(m.quantity_out);
  const hasBoth = qtyIn > 0 && qtyOut > 0;
  const fiscalEnd = lastFiscalYearEnd();
  const touchesClosedYear =
    m.movement_date <= fiscalEnd || (mode === "edit" && date !== "" && date <= fiscalEnd);

  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMode(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode]);

  function openEdit() {
    setDirection(qtyIn > 0 ? "in" : "out");
    setDate(m.movement_date);
    setQty(String(qtyIn > 0 ? qtyIn : qtyOut));
    setPrice(m.unit_price === null || m.unit_price === undefined ? "" : String(m.unit_price));
    setMemo(extractMovementMemo(m.note));
    setMsg(null);
    setMode("edit");
  }

  function run(action: () => Promise<{ ok: true } | { error: string }>) {
    setMsg(null);
    startTransition(async () => {
      try {
        const r = await action();
        if ("error" in r) {
          setMsg(r.error);
          return;
        }
        setMode(null);
        router.refresh();
      } catch (e) {
        setMsg(e instanceof Error ? e.message : `予期しないエラー: ${String(e)}`);
      }
    });
  }

  function save() {
    const quantity = Number(qty.replace(/,/g, "").trim());
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setMsg("数量は正の数を入力してください。");
      return;
    }
    // 単価欄を出さない区分では、記録済みの単価をそのまま残す
    let unitPrice = m.unit_price ?? null;
    if (allowUnitPrice && direction === "in") {
      const parsed = parseUnitPriceInput(price);
      if ("error" in parsed) {
        setMsg(parsed.error);
        return;
      }
      unitPrice = parsed.value;
    }
    run(() =>
      updateStockMovement({
        movementId: m.id,
        direction,
        quantity,
        movementDate: date,
        memo,
        unitPrice,
      }),
    );
  }

  return (
    <>
      <div className="flex justify-end gap-1.5">
        <button
          type="button"
          onClick={openEdit}
          disabled={hasBoth}
          title={hasBoth ? "入庫と出庫の両方が入った履歴は修正できません" : undefined}
          className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          修正
        </button>
        <button
          type="button"
          onClick={() => {
            setMsg(null);
            setMode("delete");
          }}
          className="whitespace-nowrap rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-800 hover:bg-red-100"
        >
          削除
        </button>
      </div>

      {mode ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 text-left">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="閉じる"
            onClick={() => setMode(null)}
          />
          <div
            role={mode === "delete" ? "alertdialog" : "dialog"}
            aria-modal="true"
            aria-labelledby={titleId}
            className="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-[var(--border)] bg-white p-5 shadow-xl"
          >
            <h2 id={titleId} className="text-lg font-semibold text-slate-900">
              {mode === "edit" ? "入出庫履歴を修正" : "この履歴を削除しますか？"}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-mono text-xs">{m.sku_code}</span>
              <span className="mx-1">·</span>
              {m.name}
            </p>

            {mode === "edit" ? (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <label className="block text-sm font-medium text-slate-700">
                    種別
                    <select
                      value={direction}
                      onChange={(e) => setDirection(e.target.value === "in" ? "in" : "out")}
                      className={`${inputClass} bg-white`}
                    >
                      <option value="in">入庫</option>
                      <option value="out">出庫</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    計上日
                    <input
                      type="date"
                      value={date}
                      max={todayIsoDateInTokyo()}
                      onChange={(e) => setDate(e.target.value)}
                      className={inputClass}
                    />
                  </label>
                </div>
                <label className="mt-3 block text-sm font-medium text-slate-700">
                  数量
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className={inputClass}
                  />
                </label>
                {allowUnitPrice && direction === "in" ? (
                  <label className="mt-3 block text-sm font-medium text-slate-700">
                    仕入単価（税抜・円・任意）
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      className={inputClass}
                    />
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      履歴の単価だけが変わります。評価単価は上の一覧で直してください。
                    </span>
                  </label>
                ) : null}
                <label className="mt-3 block text-sm font-medium text-slate-700">
                  備考（メモ）
                  <textarea
                    rows={3}
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    className={`${inputClass} resize-y text-sm`}
                  />
                </label>
                <p className="mt-3 text-xs text-slate-500">
                  保存すると、修正した差の分だけ現在庫も自動で変わります。
                </p>
              </>
            ) : (
              <>
                <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-800">
                  {m.movement_date}
                  {qtyIn > 0 ? `　入庫 ${formatQuantity(qtyIn)}` : ""}
                  {qtyOut > 0 ? `　出庫 ${formatQuantity(qtyOut)}` : ""}
                  {m.note ? (
                    <span className="mt-1 block text-xs text-slate-600">{m.note}</span>
                  ) : null}
                </p>
                <p className="mt-3 text-sm text-slate-700">
                  現在庫が
                  <strong>
                    {" "}
                    {formatQuantity(Math.abs(qtyIn - qtyOut))}{" "}
                    {qtyIn >= qtyOut ? "減ります" : "増えます"}
                  </strong>
                  。この操作は取り消せません。
                </p>
              </>
            )}

            {touchesClosedYear ? (
              <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                前期以前（{fiscalEnd} まで）の履歴です。変更すると、決算時点の在庫数も変わることがあります。
              </p>
            ) : null}
            {msg ? (
              <p className="mt-3 text-sm text-red-600" role="alert">
                {msg}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMode(null)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
              {mode === "edit" ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={save}
                  className="rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white shadow-sm hover:opacity-90 disabled:opacity-50"
                >
                  {pending ? "保存中…" : "保存"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => deleteStockMovement(m.id))}
                  className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
                >
                  {pending ? "削除中…" : "削除する"}
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
