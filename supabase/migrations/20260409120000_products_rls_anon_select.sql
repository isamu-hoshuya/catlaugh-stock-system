-- products: anon が SELECT できるように RLS を有効化しポリシーを追加
-- Supabase の API（anon キー）経由の読み取りに使用されるロールは anon。

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

-- 既存ポリシー名と衝突する再実行時は、ダッシュボードまたは手動で DROP してから適用してください。
CREATE POLICY "products_select_anon"
  ON public.products
  FOR SELECT
  TO anon
  USING (true);

-- ログインユーザー（authenticated）からも同じ条件で読み取りたい場合は、次のいずれかで対応できます。
-- 例: 上記ポリシーを DROP し、TO anon, authenticated にした1本のポリシーに置き換える。
