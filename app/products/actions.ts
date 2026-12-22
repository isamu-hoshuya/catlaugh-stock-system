"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIsoDateInTokyo } from "@/lib/datetime";
import { buildStockMovementNote } from "@/lib/products/movement-note";
import type { ProductScope, StockMovementRow } from "@/lib/products/types";
import { isValidUnitPrice } from "@/lib/products/unit-price";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type StockMovementResult = { ok: true } | { error: string };

export async function listStockMovementsForProduct(
  productId: string,
): Promise<{ data: StockMovementRow[] } | { error: string }> {
  try {
    if (!productId) {
      return { error: "商品が指定されていません。" };
    }
    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase
      .from("stock_movements")
      .select("id, product_id, movement_date, quantity_in, quantity_out, note, unit_price, created_at")
      .eq("product_id", productId)
      .order("movement_date", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) {
      return { error: formatSupabaseError(error) };
    }
    return { data: (data ?? []) as StockMovementRow[] };
  } catch (e) {
    return {
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function createProduct(input: {
  scope: ProductScope;
  sku_code: string;
  name: string;
  reorder_point: number | null;
}): Promise<{ ok: true } | { error: string }> {
  try {
    const sku = input.sku_code.trim();
    const name = input.name.trim();
    if (!sku) {
      return { error: "管理コードを入力してください。" };
    }
    if (!name) {
      return { error: "商品名を入力してください。" };
    }
    const supabase = createSupabaseServerClient();
    const { error } = await supabase.from("products").insert({
      scope: input.scope,
      sku_code: sku,
      name,
      status: "active",
      reorder_point: input.reorder_point,
      current_stock: 0,
    });
    if (error) {
      return { error: formatSupabaseError(error) };
    }
    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return {
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * stock_movements を先に削除してから products を削除（RESTRICT 回避）。
 */
export async function deleteProduct(
  productId: string,
): Promise<{ ok: true } | { error: string }> {
  try {
    if (!productId) {
      return { error: "商品が指定されていません。" };
    }
    const supabase = createSupabaseServerClient();
    const { error: delM } = await supabase
      .from("stock_movements")
      .delete()
      .eq("product_id", productId);
    if (delM) {
      return { error: `入出庫履歴の削除に失敗しました: ${formatSupabaseError(delM)}` };
    }
    const { error: delP } = await supabase.from("products").delete().eq("id", productId);
    if (delP) {
      return { error: formatSupabaseError(delP) };
    }
    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return {
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * 評価単価（税抜・円）を更新する。products.unit_price と inventory_unit_price を同じ値で保存。
 * RPC set_product_unit_price を優先し、未適用などで失敗した場合は直接 UPDATE を試す。
 */
export async function updateProductUnitPrice(
  productId: string,
  unitPrice: number,
): Promise<{ ok: true } | { error: string }> {
  try {
    if (!productId) {
      return { error: "商品が指定されていません。" };
    }
    if (!isValidUnitPrice(unitPrice)) {
      return { error: "単価は 0 以上の数値で入力してください。" };
    }

    const supabase = createSupabaseServerClient();
    const rpcResult = await supabase.rpc("set_product_unit_price", {
      p_product_id: productId,
      p_unit_price: unitPrice,
    });

    if (rpcResult.error) {
      const rpcMsg = formatSupabaseError(rpcResult.error);
      console.warn("[updateProductUnitPrice] rpc failed, trying direct path:", rpcMsg);

      const { data, error } = await supabase
        .from("products")
        .update({
          unit_price: unitPrice,
          inventory_unit_price: unitPrice,
          updated_at: new Date().toISOString(),
        })
        .eq("id", productId)
        .select("id");

      if (error) {
        return {
          error: `${formatSupabaseError(error)}（RPC 失敗後の直接更新も失敗しました。RPC: ${rpcMsg}）`,
        };
      }
      if (!data || data.length === 0) {
        return {
          error: `単価を更新できませんでした（権限により 0 件更新）。RPC: ${rpcMsg}`,
        };
      }
    }

    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 基準日時点の理論在庫数。
 * 現在の current_stock から、基準日より後の入出庫分を逆算（入庫を減じ、出庫を戻す）。
 */
export async function getInventoryAsOf(
  scope: ProductScope,
  asOfDateIso: string,
): Promise<{ stocks: Record<string, number>; effectiveAsOf: string } | { error: string }> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfDateIso)) {
      return { error: "日付の形式が不正です。" };
    }
    const todayTokyo = todayIsoDateInTokyo();
    const effectiveAsOf = asOfDateIso > todayTokyo ? todayTokyo : asOfDateIso;

    const supabase = createSupabaseServerClient();
    const { data: products, error: pe } = await supabase
      .from("products")
      .select("id, current_stock")
      .eq("scope", scope);

    if (pe) {
      return { error: formatSupabaseError(pe) };
    }

    const list = products ?? [];
    const ids = list.map((p) => p.id);
    if (ids.length === 0) {
      return { stocks: {}, effectiveAsOf };
    }

    const { data: movements, error: me } = await supabase
      .from("stock_movements")
      .select("product_id, quantity_in, quantity_out")
      .in("product_id", ids)
      .gt("movement_date", effectiveAsOf);

    if (me) {
      return { error: formatSupabaseError(me) };
    }

    const agg = new Map<string, { in: number; out: number }>();
    for (const m of movements ?? []) {
      const pid = m.product_id as string;
      const a = agg.get(pid) ?? { in: 0, out: 0 };
      a.in += Number(m.quantity_in) || 0;
      a.out += Number(m.quantity_out) || 0;
      agg.set(pid, a);
    }

    const stocks: Record<string, number> = {};
    for (const p of list) {
      const cur = Number(p.current_stock ?? 0);
      const base = Number.isNaN(cur) ? 0 : cur;
      const { in: inn, out: outt } = agg.get(p.id) ?? { in: 0, out: 0 };
      stocks[p.id] = base - inn + outt;
    }

    return { stocks, effectiveAsOf };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function formatSupabaseError(e: {
  message?: string | null;
  code?: string;
  details?: string | null;
  hint?: string | null;
}): string {
  const parts = [
    e.message && String(e.message),
    e.code && `code=${e.code}`,
    e.details && `details=${e.details}`,
    e.hint && `hint=${e.hint}`,
  ].filter(Boolean) as string[];
  return parts.length > 0 ? parts.join(" | ") : "保存に失敗しました（詳細なし）。";
}

/**
 * RLS で UPDATE / INSERT が許可されている場合の直接処理。
 * current_stock は数値として読み取り、入庫は加算・出庫は減算（マイナス在庫可）。
 */
async function applyStockMovementDirect(
  supabase: SupabaseClient,
  productId: string,
  direction: "in" | "out",
  quantity: number,
  noteLine: string,
  unitPrice: number | null,
): Promise<StockMovementResult> {
  const { data: row, error: fetchErr } = await supabase
    .from("products")
    .select("current_stock")
    .eq("id", productId)
    .maybeSingle();

  console.log("[applyStockMovementDirect] select products", {
    row,
    error: fetchErr ? formatSupabaseError(fetchErr) : null,
  });

  if (fetchErr) {
    return { error: formatSupabaseError(fetchErr) };
  }
  if (!row) {
    return { error: "商品が見つかりません。" };
  }

  const raw = row.current_stock;
  const current =
    raw === null || raw === undefined
      ? 0
      : typeof raw === "number"
        ? raw
        : Number(raw);
  if (Number.isNaN(current)) {
    return { error: "現在庫の値が不正です。" };
  }

  const newStock = direction === "in" ? current + quantity : current - quantity;
  const quantityIn = direction === "in" ? quantity : 0;
  const quantityOut = direction === "out" ? quantity : 0;
  const movementDate = todayIsoDateInTokyo();

  const insertPayload = {
    product_id: productId,
    movement_date: movementDate,
    quantity_in: quantityIn,
    quantity_out: quantityOut,
    note: noteLine,
    unit_price: unitPrice,
  };

  const { error: insErr } = await supabase.from("stock_movements").insert(insertPayload);

  console.log("[applyStockMovementDirect] insert stock_movements", {
    payload: insertPayload,
    error: insErr ? formatSupabaseError(insErr) : null,
  });

  if (insErr) {
    return { error: formatSupabaseError(insErr) };
  }

  const { data: updRows, error: updErr } = await supabase
    .from("products")
    .update({
      current_stock: newStock,
      ...(unitPrice !== null
        ? { unit_price: unitPrice, inventory_unit_price: unitPrice }
        : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", productId)
    .select("id");

  console.log("[applyStockMovementDirect] update products", {
    newStock,
    error: updErr ? formatSupabaseError(updErr) : null,
  });

  if (updErr) {
    return { error: formatSupabaseError(updErr) };
  }
  if (!updRows || updRows.length === 0) {
    return { error: "商品の更新が 0 件でした（権限を確認してください）。" };
  }

  return { ok: true };
}

export async function applyStockMovement(
  productId: string,
  direction: "in" | "out",
  quantity: number,
  note?: string | null,
  /** 仕入単価（税抜・円）。入庫時のみ有効。null/未指定なら単価は変更しない */
  unitPrice?: number | null,
): Promise<StockMovementResult> {
  try {
    if (!productId) {
      return { error: "商品が指定されていません。" };
    }
    if (direction !== "in" && direction !== "out") {
      return { error: "種別が不正です。" };
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { error: "数量は正の数で入力してください。" };
    }
    const price =
      direction === "in" && unitPrice !== null && unitPrice !== undefined
        ? unitPrice
        : null;
    if (price !== null && !isValidUnitPrice(price)) {
      return { error: "単価は 0 以上の数値で入力してください。" };
    }

    const supabase = createSupabaseServerClient();
    const noteLine = buildStockMovementNote(direction, note);

    console.log("[applyStockMovement] request", {
      productId,
      direction,
      quantity,
      unitPrice: price,
    });

    const rpcResult = await supabase.rpc("apply_stock_movement", {
      p_product_id: productId,
      p_direction: direction,
      p_quantity: quantity,
      p_note: noteLine,
      p_unit_price: price,
    });

    console.log("[applyStockMovement] rpc response", {
      data: rpcResult.data,
      error: rpcResult.error,
      errorSerialized: rpcResult.error
        ? JSON.stringify(
            {
              message: rpcResult.error.message,
              code: rpcResult.error.code,
              details: rpcResult.error.details,
              hint: rpcResult.error.hint,
            },
            null,
            2,
          )
        : null,
    });

    if (rpcResult.error) {
      const e = rpcResult.error;
      const msg = formatSupabaseError(e);
      console.warn("[applyStockMovement] rpc failed, trying direct path:", msg);

      const direct = await applyStockMovementDirect(
        supabase,
        productId,
        direction,
        quantity,
        noteLine,
        price,
      );
      console.log("[applyStockMovement] direct path result", direct);

      if ("error" in direct) {
        return {
          error:
            direct.error +
            "（RPC 失敗後の直接更新も失敗しました。RPC: " +
            msg +
            "）",
        };
      }

      revalidatePath("/products");
      return { ok: true };
    }

    console.log("[applyStockMovement] rpc success data:", rpcResult.data);

    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    console.error("[applyStockMovement] exception", e);
    const msg =
      e instanceof Error
        ? e.message
        : typeof e === "string"
          ? e
          : JSON.stringify(e);
    return {
      error: msg && msg !== "null" ? msg : "予期しないエラーが発生しました。",
    };
  }
}

/** 履歴の修正・削除 RPC のエラーを画面向けの文言にする */
function formatMovementRpcError(e: Parameters<typeof formatSupabaseError>[0]): string {
  if (e.code === "PGRST202") {
    return "修正・削除用のデータベース設定（SQL）がまだ適用されていません。";
  }
  // P0001 = 関数内の RAISE EXCEPTION（日本語の文言をそのまま出す）
  if (e.code === "P0001" && e.message) return e.message;
  return formatSupabaseError(e);
}

/**
 * 入出庫履歴を1件修正し、差分だけ現在庫を補正する。
 * 履歴と在庫がずれないよう、1トランザクションの RPC のみで行う（直接更新はしない）。
 */
export async function updateStockMovement(input: {
  movementId: string;
  direction: "in" | "out";
  quantity: number;
  movementDate: string;
  memo: string;
  unitPrice: number | null;
}): Promise<StockMovementResult> {
  try {
    if (!input.movementId) {
      return { error: "履歴が指定されていません。" };
    }
    if (input.direction !== "in" && input.direction !== "out") {
      return { error: "種別が不正です。" };
    }
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) {
      return { error: "数量は正の数で入力してください。" };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.movementDate)) {
      return { error: "計上日を入力してください。" };
    }
    if (input.movementDate > todayIsoDateInTokyo()) {
      return { error: "計上日は今日以前の日付にしてください。" };
    }
    const price = input.direction === "in" ? input.unitPrice : null;
    if (price !== null && !isValidUnitPrice(price)) {
      return { error: "単価は 0 以上の数値で入力してください。" };
    }

    const supabase = createSupabaseServerClient();
    const { error } = await supabase.rpc("update_stock_movement", {
      p_movement_id: input.movementId,
      p_direction: input.direction,
      p_quantity: input.quantity,
      p_movement_date: input.movementDate,
      p_note: buildStockMovementNote(input.direction, input.memo),
      p_unit_price: price,
    });
    if (error) {
      return { error: formatMovementRpcError(error) };
    }
    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** 入出庫履歴を1件削除し、その分の現在庫を戻す（1トランザクションの RPC） */
export async function deleteStockMovement(movementId: string): Promise<StockMovementResult> {
  try {
    if (!movementId) {
      return { error: "履歴が指定されていません。" };
    }
    const supabase = createSupabaseServerClient();
    const { error } = await supabase.rpc("delete_stock_movement", {
      p_movement_id: movementId,
    });
    if (error) {
      return { error: formatMovementRpcError(error) };
    }
    revalidatePath("/products");
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
