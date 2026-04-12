"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useState, useTransition } from "react";
import { deleteProduct } from "./actions";

type Props = {
  productId: string;
  skuCode: string;
  productName: string;
};

function TrashIcon() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
      <line x1="10" x2="10" y1="11" y2="17" />
      <line x1="14" x2="14" y1="11" y2="17" />
    </svg>
  );
}

export function DeleteProductButton({ productId, skuCode, productName }: Props) {
  const router = useRouter();
  const titleId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!confirmOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirmOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  function runDelete() {
    setMsg(null);
    startTransition(async () => {
      const r = await deleteProduct(productId);
      if ("error" in r) {
        setMsg(r.error);
        return;
      }
      setConfirmOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        title="商品を削除"
        onClick={() => {
          setMsg(null);
          setConfirmOpen(true);
        }}
        className="inline-flex items-center justify-center rounded-md border border-red-200 bg-red-50 p-1.5 text-red-800 hover:bg-red-100"
      >
        <TrashIcon />
        <span className="sr-only">削除</span>
      </button>

      {confirmOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="閉じる"
            onClick={() => setConfirmOpen(false)}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="relative z-10 w-full max-w-md rounded-xl border border-red-200 bg-white p-5 shadow-xl"
          >
            <h2 id={titleId} className="text-lg font-semibold text-red-900">
              商品を削除しますか？
            </h2>
            <p className="mt-2 text-sm text-slate-700">
              次の商品と、関連する<strong>入出庫履歴すべて</strong>が削除されます。この操作は取り消せません。
            </p>
            <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-800">
              <span className="font-mono text-xs">{skuCode}</span>
              <span className="mx-1">·</span>
              {productName}
            </p>
            {msg ? (
              <p className="mt-3 text-sm text-red-600" role="alert">
                {msg}
              </p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={runDelete}
                className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-red-700 disabled:opacity-50"
              >
                {pending ? "削除中…" : "削除する"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
