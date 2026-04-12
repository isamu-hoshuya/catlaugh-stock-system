-- apply_stock_movement に備考（note）を渡せるようにする（3引数版を置き換え）

DROP FUNCTION IF EXISTS public.apply_stock_movement(uuid, text, numeric);

CREATE OR REPLACE FUNCTION public.apply_stock_movement(
  p_product_id uuid,
  p_direction text,
  p_quantity numeric,
  p_note text DEFAULT NULL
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
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'quantity must be positive';
  END IF;
  IF p_direction NOT IN ('in', 'out') THEN
    RAISE EXCEPTION 'direction must be in or out';
  END IF;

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
    note
  )
  VALUES (
    p_product_id,
    v_movement_date,
    v_in,
    v_out,
    v_note
  );

  UPDATE public.products
  SET
    current_stock = v_new,
    updated_at = now()
  WHERE id = p_product_id;

  RETURN jsonb_build_object(
    'new_stock', v_new,
    'movement_date', v_movement_date
  );
END;
$$;

COMMENT ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text) IS
  '入庫(in)・出庫(out)を記録し products.current_stock を更新する。p_note に備考（空なら 入庫/出庫 のみ）';

GRANT EXECUTE ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text) TO anon;
GRANT EXECUTE ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_stock_movement(uuid, text, numeric, text) TO service_role;
