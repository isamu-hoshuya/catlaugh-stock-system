"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { formatMoney } from "@/lib/products/display";
import { parseUnitPriceInput } from "@/lib/products/unit-price";
import { updateProductUnitPrice } from "./actions";

type Props = {
  productId: string;
  productName: string;
  unitPrice: number | null;
  /** false のときは表示のみ（商品在庫タブなど） */
  editable: boolean;
};

/**
 * 一覧の「評価単価」セル。editable のときクリックでその場編集。
 * Enter / 保存ボタンで保存、Esc / 取消で元に戻す。
 */
export function UnitPriceCell({ productId, productName, unitPrice, editable }: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const display = unitPrice === null ? "—" : `¥${formatMoney(unitPrice)}`;

  if (!editable) {
    return <>{display}</>;
  }

  function startEdit() {
    setValue(unitPrice === null ? "" : String(unitPrice));
    setMsg(null);
    setEditing(true);
  }

  function cancel() {
    setEditing(false);
    setMsg(null);
  }

  function save() {
    const parsed = parseUnitPriceInput(value);
    if ("error" in parsed) {
      setMsg(parsed.error);
      return;
    }
    if (parsed.value === null) {
      setMsg("単価を入力してください。");
      return;
    }
    if (parsed.value === unitPrice) {
      cancel();
      return;
    }
    const next = parsed.value;
    setMsg(null);
    startTransition(async () => {
      try {
        const r = await updateProductUnitPrice(productId, next);
        if ("error" in r) {
          setMsg(r.error);
          return;
        }
        setEditing(false);
        router.refresh();
      } catch (e) {
        setMsg(e instanceof Error ? e.message : `予期しないエラー: ${String(e)}`);
      }
    });
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={startEdit}
        title="クリックして評価単価を編集（税抜・円）"
        aria-label={`${productName} の評価単価を編集`}
        className="rounded px-1 tabular-nums underline decoration-dotted decoration-slate-400 underline-offset-4 hover:bg-slate-100 hover:decoration-slate-600 print:no-underline"
      >
        {display}
      </button>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center justify-end gap-1">
        <span className="text-xs text-slate-500">¥</span>
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          disabled={pending}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            }
          }}
          placeholder="例: 24.3"
          aria-label={`${productName} の評価単価（税抜・円）`}
          className="w-24 rounded-md border border-slate-300 px-2 py-1 text-right text-sm tabular-nums text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
        />
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="rounded-md bg-[var(--accent)] px-2 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "保存中…" : "保存"}
        </button>
        <button
          type="button"
          onClick={cancel}
          disabled={pending}
          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          取消
        </button>
      </div>
      <span className="text-[10px] text-slate-500">税抜・円</span>
      {msg ? (
        <p className="max-w-[16rem] text-left text-xs text-red-600" role="alert">
          {msg}
        </p>
      ) : null}
    </div>
  );
}
