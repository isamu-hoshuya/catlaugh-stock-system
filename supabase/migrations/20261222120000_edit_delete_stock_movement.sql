-- 入出庫履歴の修正・削除
--
-- 1. update_stock_movement: 履歴1件を修正し、差分だけ products.current_stock を補正
-- 2. delete_stock_movement: 履歴1件を削除し、その分の在庫数を元に戻す
--
-- どちらも評価単価（products.unit_price / inventory_unit_price）は変更しない。
-- 差分は画面の値ではなく DB の行から計算し、行ロックするため、
-- 二重クリックや同時操作でも在庫が二重に補正されることはない。
-- 既存データは変更しない（関数を追加するだけ）。

BEGIN;

CREATE OR REPLACE FUNCTION public.update_stock_movement(
  p_movement_id uuid,
  p_direction text,
  p_quantity numeric,
  p_movement_date date,
  p_note text DEFAULT NULL,
  p_unit_price numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.stock_movements%ROWTYPE;
  v_in numeric;
  v_out numeric;
  v_new_stock numeric;
BEGIN
  IF p_direction IS NULL OR p_direction NOT IN ('in', 'out') THEN
    RAISE EXCEPTION '種別が不正です。';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION '数量は正の数で入力してください。';
  END IF;
  IF p_movement_date IS NULL
     OR p_movement_date > (timezone('Asia/Tokyo', now()))::date THEN
    RAISE EXCEPTION '計上日は今日以前の日付にしてください。';
  END IF;
  IF p_unit_price IS NOT NULL AND p_unit_price < 0 THEN
    RAISE EXCEPTION '単価は 0 以上の数値で入力してください。';
  END IF;

  SELECT * INTO v_old
  FROM public.stock_movements
  WHERE id = p_movement_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'この履歴はすでに削除されています。画面を再読み込みしてください。';
  END IF;
  IF v_old.quantity_in > 0 AND v_old.quantity_out > 0 THEN
    RAISE EXCEPTION '入庫と出庫の両方が入った履歴は修正できません。';
  END IF;

  v_in := CASE WHEN p_direction = 'in' THEN p_quantity ELSE 0 END;
  v_out := CASE WHEN p_direction = 'out' THEN p_quantity ELSE 0 END;

  UPDATE public.stock_movements
  SET
    movement_date = p_movement_date,
    quantity_in = v_in,
    quantity_out = v_out,
    note = NULLIF(trim(p_note), ''),
    unit_price = CASE WHEN p_direction = 'in' THEN p_unit_price ELSE NULL END
  WHERE id = p_movement_id;

  UPDATE public.products
  SET
    current_stock = COALESCE(current_stock, 0)
      - (v_old.quantity_in - v_old.quantity_out)
      + (v_in - v_out),
    updated_at = now()
  WHERE id = v_old.product_id
  RETURNING current_stock INTO v_new_stock;

  RETURN jsonb_build_object('new_stock', v_new_stock);
END;
$$;

COMMENT ON FUNCTION public.update_stock_movement(uuid, text, numeric, date, text, numeric) IS
  '入出庫履歴1件を修正し、差分だけ products.current_stock を補正する。評価単価は変更しない';

CREATE OR REPLACE FUNCTION public.delete_stock_movement(p_movement_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.stock_movements%ROWTYPE;
  v_new_stock numeric;
BEGIN
  DELETE FROM public.stock_movements
  WHERE id = p_movement_id
  RETURNING * INTO v_old;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'この履歴はすでに削除されています。画面を再読み込みしてください。';
  END IF;

  UPDATE public.products
  SET
    current_stock = COALESCE(current_stock, 0) - v_old.quantity_in + v_old.quantity_out,
    updated_at = now()
  WHERE id = v_old.product_id
  RETURNING current_stock INTO v_new_stock;

  RETURN jsonb_build_object('new_stock', v_new_stock);
END;
$$;

COMMENT ON FUNCTION public.delete_stock_movement(uuid) IS
  '入出庫履歴1件を削除し、その分の在庫数を products.current_stock から戻す。評価単価は変更しない';

GRANT EXECUTE ON FUNCTION public.update_stock_movement(uuid, text, numeric, date, text, numeric)
  TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_stock_movement(uuid)
  TO anon, authenticated, service_role;

COMMIT;

-- PostgREST のスキーマキャッシュを再読み込み
NOTIFY pgrst, 'reload schema';
