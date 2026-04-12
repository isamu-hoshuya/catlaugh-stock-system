-- Inventory + fiscal periods (案A: 会計期ごとの期首数量を period_opening_balances で保持)
-- Supabase (PostgreSQL). Run after project init.
-- 会計期末の「数量・金額」はビューで算出。金額は評価単価 × 期末数量（後述）。

-- ---------------------------------------------------------------------------
-- ENUM 相当（PostgreSQL は CHECK で十分。将来 enum にしてもよい）
-- ---------------------------------------------------------------------------

-- scope: purchase = 仕入在庫（部材・仕入品）, retail = 商品在庫（販売商品）
-- product_status: active = 使用中, discontinued = 廃番

-- ---------------------------------------------------------------------------
-- 会計期（20期・21期…）
-- ---------------------------------------------------------------------------

CREATE TABLE public.fiscal_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_code text NOT NULL UNIQUE,
  label text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  is_closed boolean NOT NULL DEFAULT false,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fiscal_periods_dates_chk CHECK (period_start <= period_end)
);

COMMENT ON TABLE public.fiscal_periods IS '会計期マスタ（例: period_code=20, label=第20期）';
COMMENT ON COLUMN public.fiscal_periods.period_code IS '内部コード（例: 20, 2024）。一意';
COMMENT ON COLUMN public.fiscal_periods.label IS '表示名（例: 第20期）';
COMMENT ON COLUMN public.fiscal_periods.is_closed IS '締め済みなら履歴修正を制限する等に利用可';

CREATE INDEX fiscal_periods_period_dates_idx ON public.fiscal_periods (period_start, period_end);

-- ---------------------------------------------------------------------------
-- 商品マスタ（仕入スコープ / 商品スコープを1テーブルで区別）
-- ---------------------------------------------------------------------------

CREATE TABLE public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope text NOT NULL,
  sku_code text NOT NULL,
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  reorder_point numeric,
  inventory_unit_price numeric,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT products_scope_chk CHECK (scope IN ('purchase', 'retail')),
  CONSTRAINT products_status_chk CHECK (status IN ('active', 'discontinued')),
  CONSTRAINT products_sku_unique UNIQUE (scope, sku_code)
);

COMMENT ON TABLE public.products IS '商品・仕入品マスタ。管理コードは scope 単位で一意';
COMMENT ON COLUMN public.products.scope IS 'purchase=仕入在庫, retail=商品在庫';
COMMENT ON COLUMN public.products.inventory_unit_price IS '期末評価・帳簿在庫金額用の単価。商品=卸単価想定。仕入は原価単価等を手入力';

CREATE INDEX products_scope_idx ON public.products (scope);

-- ---------------------------------------------------------------------------
-- 会計期ごとの「期首数量」（案Aの核）
-- ---------------------------------------------------------------------------

CREATE TABLE public.period_opening_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fiscal_period_id uuid NOT NULL REFERENCES public.fiscal_periods (id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  opening_quantity numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT period_opening_balances_unique UNIQUE (fiscal_period_id, product_id)
);

COMMENT ON TABLE public.period_opening_balances IS '各会計期の期首在庫数量。Excelの「繰越在庫数」相当';
COMMENT ON COLUMN public.period_opening_balances.opening_quantity IS '当期内の入出庫計算の起点となる数量';

CREATE INDEX period_opening_balances_period_idx ON public.period_opening_balances (fiscal_period_id);
CREATE INDEX period_opening_balances_product_idx ON public.period_opening_balances (product_id);

-- ---------------------------------------------------------------------------
-- 入出庫履歴（日付は会計期に含まれる範囲で集計）
-- ---------------------------------------------------------------------------

CREATE TABLE public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products (id) ON DELETE RESTRICT,
  movement_date date NOT NULL,
  quantity_in numeric NOT NULL DEFAULT 0,
  quantity_out numeric NOT NULL DEFAULT 0,
  note text,
  line_status text,
  source_import_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_movements_qty_non_negative_chk CHECK (
    quantity_in >= 0 AND quantity_out >= 0 AND (quantity_in > 0 OR quantity_out > 0)
  )
);

COMMENT ON TABLE public.stock_movements IS '入出庫トランザクション。会計期は movement_date が属する fiscal_periods で決定';
COMMENT ON COLUMN public.stock_movements.source_import_id IS 'ExcelインポートバッチID等（任意）';

CREATE INDEX stock_movements_product_date_idx ON public.stock_movements (product_id, movement_date);
CREATE INDEX stock_movements_date_idx ON public.stock_movements (movement_date);

-- ---------------------------------------------------------------------------
-- 会計期末の評価単価（期ごとに上書きしたい場合。NULL なら products.inventory_unit_price を使用）
-- ---------------------------------------------------------------------------

CREATE TABLE public.period_product_valuations (
  fiscal_period_id uuid NOT NULL REFERENCES public.fiscal_periods (id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products (id) ON DELETE CASCADE,
  closing_unit_price numeric NOT NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (fiscal_period_id, product_id)
);

COMMENT ON TABLE public.period_product_valuations IS '期末のみ単価が変わる場合の上書き。会計事務所提出用の評価単価を期で固定したいときに使用';

-- ---------------------------------------------------------------------------
-- 更新日時トリガ（任意・同一パターンで統一）
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER fiscal_periods_set_updated_at
  BEFORE UPDATE ON public.fiscal_periods
  FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

CREATE TRIGGER products_set_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

CREATE TRIGGER period_opening_balances_set_updated_at
  BEFORE UPDATE ON public.period_opening_balances
  FOR EACH ROW EXECUTE PROCEDURE public.set_updated_at();

-- ---------------------------------------------------------------------------
-- ビュー: 会計期内の入出庫集計（期中の合計）
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.v_period_movement_totals AS
SELECT
  fp.id AS fiscal_period_id,
  fp.period_code,
  fp.label AS fiscal_period_label,
  fp.period_start,
  fp.period_end,
  sm.product_id,
  COALESCE(SUM(sm.quantity_in), 0) AS total_in,
  COALESCE(SUM(sm.quantity_out), 0) AS total_out
FROM public.fiscal_periods fp
JOIN public.stock_movements sm
  ON sm.movement_date >= fp.period_start
 AND sm.movement_date <= fp.period_end
GROUP BY fp.id, fp.period_code, fp.label, fp.period_start, fp.period_end, sm.product_id;

COMMENT ON VIEW public.v_period_movement_totals IS '期間内の入庫合計・出庫合計（商品×会計期）';

-- ---------------------------------------------------------------------------
-- ビュー: 期末数量・評価単価・期末金額（会計提出の主ビュー）
-- 期末数量 = 期首数量 + 期内入庫 - 期内出庫
-- 期末金額 = 期末数量 × 評価単価（period_product_valuations があれば優先）
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.v_period_closing_inventory AS
WITH ob AS (
  SELECT
    pob.fiscal_period_id,
    pob.product_id,
    pob.opening_quantity
  FROM public.period_opening_balances pob
),
mov AS (
  SELECT * FROM public.v_period_movement_totals
),
combined AS (
  SELECT
    fp.id AS fiscal_period_id,
    fp.period_code,
    fp.label AS fiscal_period_label,
    fp.period_start,
    fp.period_end,
    p.id AS product_id,
    p.scope,
    p.sku_code,
    p.name,
    p.status AS product_status,
    COALESCE(ob.opening_quantity, 0) AS opening_quantity,
    COALESCE(mov.total_in, 0) AS total_in,
    COALESCE(mov.total_out, 0) AS total_out,
    COALESCE(ob.opening_quantity, 0) + COALESCE(mov.total_in, 0) - COALESCE(mov.total_out, 0) AS closing_quantity,
    COALESCE(ppv.closing_unit_price, p.inventory_unit_price) AS valuation_unit_price
  FROM public.fiscal_periods fp
  CROSS JOIN public.products p
  LEFT JOIN ob
    ON ob.fiscal_period_id = fp.id AND ob.product_id = p.id
  LEFT JOIN mov
    ON mov.fiscal_period_id = fp.id AND mov.product_id = p.id
  LEFT JOIN public.period_product_valuations ppv
    ON ppv.fiscal_period_id = fp.id AND ppv.product_id = p.id
)
SELECT
  fiscal_period_id,
  period_code,
  fiscal_period_label,
  period_start,
  period_end,
  product_id,
  scope,
  sku_code,
  name,
  product_status,
  opening_quantity,
  total_in,
  total_out,
  closing_quantity,
  valuation_unit_price,
  CASE
    WHEN valuation_unit_price IS NULL THEN NULL
    ELSE closing_quantity * valuation_unit_price
  END AS closing_amount
FROM combined
WHERE
  opening_quantity <> 0
  OR total_in <> 0
  OR total_out <> 0
  OR closing_quantity <> 0;

COMMENT ON VIEW public.v_period_closing_inventory IS '会計期ごとの期末在庫数量・評価単価・期末金額。提出用明細のベース';

-- ---------------------------------------------------------------------------
-- ビュー: スコープ別の期末金額サマリ（仕入在庫合計・商品在庫合計）
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.v_period_closing_totals_by_scope AS
SELECT
  fiscal_period_id,
  period_code,
  fiscal_period_label,
  scope,
  SUM(closing_quantity) AS sum_closing_quantity,
  SUM(COALESCE(closing_amount, 0)) AS sum_closing_amount
FROM public.v_period_closing_inventory
GROUP BY fiscal_period_id, period_code, fiscal_period_label, scope;

COMMENT ON VIEW public.v_period_closing_totals_by_scope IS '会計期×scope（purchase / retail）ごとの数量合計・金額合計';

-- ---------------------------------------------------------------------------
-- ビュー: 会計期の全額合計（1行サマリ）
-- ---------------------------------------------------------------------------

CREATE OR REPLACE VIEW public.v_period_closing_grand_totals AS
SELECT
  fiscal_period_id,
  period_code,
  fiscal_period_label,
  SUM(COALESCE(closing_amount, 0)) AS grand_total_closing_amount,
  SUM(closing_quantity) AS grand_total_closing_quantity
FROM public.v_period_closing_inventory
GROUP BY fiscal_period_id, period_code, fiscal_period_label;

COMMENT ON VIEW public.v_period_closing_grand_totals IS '会計期ごとの期末在庫金額の総計（参考）';
