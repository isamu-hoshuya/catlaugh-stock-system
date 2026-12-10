export type ProductScope = "purchase" | "retail";

export type ProductRow = {
  id: string;
  scope: ProductScope;
  sku_code: string;
  name: string;
  status: "active" | "discontinued";
  /** 現在庫（マイナス可） */
  current_stock: number | null;
  reorder_point: number | null;
  /** 評価単価（単価）。DB の unit_price */
  unit_price?: number | null;
  /** 旧スキーマ互換 */
  inventory_unit_price: number | null;
  created_at: string;
  updated_at: string;
};

/** stock_movements 行（一覧・履歴用） */
export type StockMovementRow = {
  id: string;
  product_id: string;
  movement_date: string;
  quantity_in: number;
  quantity_out: number;
  note: string | null;
  /** 仕入単価（税抜・円）。入庫時の任意入力 */
  unit_price?: number | null;
  created_at: string;
};

/** 画面下部の全履歴表示用（商品名付き） */
export type StockMovementWithProduct = StockMovementRow & {
  sku_code: string;
  name: string;
};
