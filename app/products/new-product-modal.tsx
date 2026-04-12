"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import type { ProductScope } from "@/lib/products/types";
import { createProduct } from "./actions";

type Props = {
  scope: ProductScope;
};

export function NewProductModal({ scope }: Props) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [reorder, setReorder] = useState("");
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

  function reset() {
    setSku("");
    setName("");
    setReorder("");
    setMsg(null);
  }

  function submit() {
    const skuT = sku.trim();
    const nameT = name.trim();
    const rRaw = reorder.replace(/,/g, "").trim();
    let reorderNum: number | null = null;
    if (rRaw !== "") {
      const n = Number(rRaw);
      if (!Number.isFinite(n) || n < 0) {
        setMsg("発注点は0以上の数で入力するか、空にしてください。");
        return;
      }
      reorderNum = n;
    }
    setMsg(null);
    startTransition(async () => {
      const r = await createProduct({
        scope,
        sku_code: skuT,
        name: nameT,
        reorder_point: reorderNum,
      });
      if ("error" in r) {
        setMsg(r.error);
        return;
      }
      setOpen(false);
      reset();
      router.refresh();
    });
  }

  const scopeLabel = scope === "purchase" ? "仕入在庫" : "商品在庫";

  return (
    <>
      <button
        type="button"
        onClick={() => {
          reset();
          setOpen(true);
        }}
        className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm font-medium text-slate-800 shadow-sm hover:bg-slate-50"
      >
        新規アイテム登録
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
            className="relative z-10 w-full max-w-md rounded-xl border border-[var(--border)] bg-white p-5 shadow-xl"
          >
            <h2 id={titleId} className="text-lg font-semibold text-slate-900">
              新規アイテム登録
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              区分: <strong>{scopeLabel}</strong>
            </p>
            <div className="mt-4 space-y-3">
              <label className="block text-sm font-medium text-slate-700">
                管理コード
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  autoComplete="off"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                商品名
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  autoComplete="off"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700">
                発注点（任意）
                <input
                  type="text"
                  inputMode="decimal"
                  value={reorder}
                  onChange={(e) => setReorder(e.target.value)}
                  placeholder="空欄可"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-slate-900 shadow-sm focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                  autoComplete="off"
                />
              </label>
            </div>
            {msg ? (
              <p className="mt-3 text-sm text-red-600" role="alert">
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
                {pending ? "登録中…" : "登録"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
