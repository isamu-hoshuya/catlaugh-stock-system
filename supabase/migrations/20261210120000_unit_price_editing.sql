-- 評価単価の編集・入庫時の仕入単価記録
--
-- 1. stock_movements.unit_price（仕入単価・税抜・円、任意）を追加
-- 2. set_product_unit_price: products.unit_price と inventory_unit_price を同じ値で更新
-- 3. apply_stock_movement に p_unit_price を追加（入庫で指定時のみ、記録＋商品単価を更新）
--
-- 評価方法は最終仕入原価法（決算日以前の直近の仕入単価・税抜）。
-- 一覧の「評価単価」は products.unit_price、期末ビューは products.inventory_unit_price を
-- 参照するため、両列を常に同じ値に保つ。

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

-- products.unit_price は本番 DB に既に存在する前提（念のため IF NOT EXISTS）
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS unit_price numeric;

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
-- 3. apply_stock_movement（p_unit_price 追加版。4引数版を置き換え）
-- ---------------------------------------------------------------------------

DROP FUNCTION IF EXISTS public.apply_stock_movement(uuid, text, numeric, text);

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

-- PostgREST のスキーマキャッシュを再読み込み（新しい関数シグネチャを即時反映）
NOTIFY pgrst, 'reload schema';
