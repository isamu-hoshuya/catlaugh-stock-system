import type { ProductRow } from "./types";

/** 管理コード・商品名に部分一致（大小文字区別なし） */
export function filterProductsByQuery(rows: ProductRow[], query: string): ProductRow[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return rows;
  return rows.filter(
    (p) =>
      p.sku_code.toLowerCase().includes(needle) || p.name.toLowerCase().includes(needle),
  );
}
