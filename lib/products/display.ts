import type { ProductRow } from "./types";

/** 評価単価として使う値（unit_price を優先） */
export function evaluationUnitPrice(p: ProductRow): number | null {
  const u = p.unit_price ?? p.inventory_unit_price;
  if (u === null || u === undefined) return null;
  const n = typeof u === "number" ? u : Number(u);
  return Number.isNaN(n) ? null : n;
}

/** 在庫金額（現在庫 × 評価単価）。単価が無いときは null */
export function lineInventoryValueYen(p: ProductRow): number | null {
  const unit = evaluationUnitPrice(p);
  if (unit === null) return null;
  const stock = p.current_stock;
  const s = stock === null || stock === undefined ? 0 : Number(stock);
  if (Number.isNaN(s)) return null;
  return s * unit;
}

export function labelStatus(s: ProductRow["status"]): string {
  return s === "active" ? "使用中" : "廃番";
}

export function formatMoney(n: number | null): string {
  if (n === null || Number.isNaN(n)) return "—";
  return new Intl.NumberFormat("ja-JP").format(n);
}

export function formatQuantity(n: number | null): string {
  if (n === null || Number.isNaN(n)) return "—";
  return new Intl.NumberFormat("ja-JP").format(n);
}

export function isReorderAlert(p: ProductRow): boolean {
  const reorder = p.reorder_point;
  const stock = p.current_stock;
  if (reorder === null || reorder === undefined) return false;
  if (stock === null || stock === undefined) return false;
  return stock <= reorder;
}

/** 基準日在庫数量で発注アラート */
export function isReorderAlertForStock(p: ProductRow, stock: number): boolean {
  const reorder = p.reorder_point;
  if (reorder === null || reorder === undefined) return false;
  return stock <= reorder;
}

/** 単価 × 在庫数量（棚卸・基準日用） */
export function lineValueYenForStock(stock: number, unit: number | null): number | null {
  if (unit === null) return null;
  if (Number.isNaN(stock)) return null;
  return stock * unit;
}
