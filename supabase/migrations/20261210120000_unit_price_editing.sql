-- 評価単価の編集・入庫時の仕入単価記録
--
-- 1. stock_movements.unit_price（仕入単価・税抜・円、任意）を追加
-- 2. set_product_unit_price: products.unit_price と inventory_unit_price を同じ値で更新
-- 3. apply_stock_movement を作り直し（本番の実態に合わせた修正版）
--    - 既存の apply_stock_movement は引数の型・名前に関係なく全オーバーロードを DROP
--      （本番には (uuid, text, integer, text) 版＝p_movement_type / movement_type / quantity 列を
--        参照する壊れた関数がある。repo には (uuid, text, numeric, text) 版がある）
--    - アプリが呼ぶ引数名 p_direction に合わせる
--    - quantity_in / quantity_out に書く、数量は numeric（0.7袋などの小数可）
--    - movement_date は Asia/Tokyo の日付
--    - p_unit_price（任意）: 入庫で指定時のみ stock_movements.unit_price に記録し、評価単価を更新
--
-- 評価方法は最終仕入原価法（決算日以前の直近の仕入単価・税抜）。
-- 一覧の「評価単価」は products.unit_price、期末ビューは products.inventory_unit_price を
-- 参照するため、両列を常に同じ値に保つ。
--
-- 全体を1トランザクションで実行（途中で失敗したら何も変更されない）。

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. 前提チェック：数量・単価の列が numeric でなければ中止
--    （integer だと 0.7 や 24.3 が黙って丸められるため）
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT t.table_name, t.column_name, c.data_type
    FROM (VALUES
      ('products', 'current_stock'),
      ('products', 'unit_price'),
      ('products', 'inventory_unit_price'),
      ('stock_movements', 'quantity_in'),
      ('stock_movements', 'quantity_out')
    ) AS t(table_name, column_name)
    LEFT JOIN information_schema.columns c
      ON c.table_schema = 'public'
     AND c.table_name = t.table_name
     AND c.column_name = t.column_name
  LOOP
    IF r.data_type IS DISTINCT FROM 'numeric' THEN
      RAISE EXCEPTION '前提チェック失敗: public.%.% の型が % です（numeric を想定）。適用を中止しました。',
        r.table_name, r.column_name, COALESCE(r.data_type, '列なし');
    END IF;
  END LOOP;
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. stock_movements.unit_price
-- ---------------------------------------------------------------------------

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS unit_price numeric;

ALTER TABLE public.stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_unit_price_non_negative_chk;

ALTER TABLE public.stock_movements
  ADD CONSTRAINT stock_movements_unit_price_non_negative_chk
  CHECK (unit_price IS NULL OR unit_price >= 0);

COMMENT ON COLUMN public.stock_movements.unit_price IS
  '仕入単価（税抜・円）。入庫時に任意入力。NULL = 未入力';

-- ---------------------------------------------------------------------------
-- 2. set_product_unit_price
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_product_unit_price(
  p_product_id uuid,
  p_unit_price numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_unit_price IS NULL OR p_unit_price < 0 THEN
    RAISE EXCEPTION 'unit_price must be zero or positive';
  END IF;

  UPDATE public.products
  SET
    unit_price = p_unit_price,
    inventory_unit_price = p_unit_price,
    updated_at = now()
  WHERE id = p_product_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'product not found';
  END IF;

  RETURN jsonb_build_object('unit_price', p_unit_price);
END;
$$;

COMMENT ON FUNCTION public.set_product_unit_price(uuid, numeric) IS
  '評価単価を更新する（products.unit_price と inventory_unit_price を同じ値に）';

GRANT EXECUTE ON FUNCTION public.set_product_unit_price(uuid, numeric) TO anon;
GRANT EXECUTE ON FUNCTION public.set_product_unit_price(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_product_unit_price(uuid, numeric) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. apply_stock_movement（作り直し）
-- ---------------------------------------------------------------------------

-- 本番の (uuid, text, integer, text) 版を明示的に削除
DROP FUNCTION IF EXISTS public.apply_stock_movement(uuid, text, integer, text);
-- repo の (uuid, text, numeric, text) 版
DROP FUNCTION IF EXISTS public.apply_stock_movement(uuid, text, numeric, text);
-- 上記以外のシグネチャが残っていても確実に消す（名前で全オーバーロードを DROP）
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'apply_stock_movement'
  LOOP
    EXECUTE format('DROP FUNCTION %s', r.sig);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_stock_movement(
  p_product_id uuid,
  p_direction text,
  p_quantity numeric,
  p_note text DEFAULT NULL,
  p_unit_price numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_current numeric;
  v_new numeric;
  v_in numeric;
  v_out numeric;
  v_movement_date date;
  v_note text;
  v_unit_price numeric;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'quantity must be positive';
  END IF;
  IF p_direction NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'direction must be in or out';
  END IF;
  IF p_unit_price IS NOT NULL AND p_unit_price < 0 THEN
    RAISE EXCEPTION 'unit_price must be zero or positive';
  END IF;

  -- 単価は入庫のときだけ扱う
  v_unit_price := CASE WHEN p_direction = 'in' THEN p_unit_price ELSE NULL END;

  v_movement_date := (timezone('Asia/Tokyo', now()))::date;

  SELECT current_stock INTO v_current
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'product not found';
  END IF;

  v_current := COALESCE(v_current, 0);

  IF p_direction = 'in' THEN
    v_in := p_quantity;
    v_out := 0;
    v_new := v_current + p_quantity;
  ELSE
    v_in := 0;
    v_out := p_quantity;
    v_new := v_current - p_quantity;
  END IF;

  v_note := COALESCE(
    NULLIF(trim(p_note), ''),
    CASE WHEN p_direction = 'in' THEN '入庫' ELSE '出庫' END
  );

  INSERT INTO public.stock_movements (
    product_id,
    movement_date,
    quantity_in,
    quantity_out,
    note,
    unit_price
  )
  VALUES (
    p_product_id,
    v_movement_date,
    v_in,
    v_out,
    v_note,
    v_unit_price
  );

  IF v_unit_price IS NOT NULL THEN
    UPDATE public.products
    SET
      current_stock = v_new,
      unit_price = v_unit_price,
      inventory_unit_price = v_unit_price,
      updated_at = now()
    WHERE id = p_product_id;
  ELSE
    UPDATE public.products
    SET
      current_stock = v_new,
      updated_at = now()
    WHERE id = p_product_id;
  END IF;

  RETURN jsonb_build_object(
    'new_stock', v_new,
    'movement_date', v_movement_date,
    'unit_price', v_unit_price
  );
END;
$$;

COMMENT ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text, numeric) IS
  '入庫(in)・出庫(out)を記録し products.current_stock を更新する。入庫で p_unit_price 指定時は stock_movements.unit_price に記録し、products.unit_price / inventory_unit_price も更新';

GRANT EXECUTE ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text, numeric) TO anon;
GRANT EXECUTE ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text, numeric) TO service_role;

COMMIT;

-- PostgREST のスキーマキャッシュを再読み込み（新しい関数シグネチャを即時反映）
NOTIFY pgrst, 'reload schema';
