import "server-only";

/**
 * サーバー側で使う Supabase URL。
 * SUPABASE_URL を優先（ビルド時インラインされにくい）、なければ NEXT_PUBLIC_SUPABASE_URL。
 */
export function getSupabaseServerUrl(): string {
  return (
    process.env.SUPABASE_URL?.trim() ??
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ??
    ""
  );
}

/**
 * サーバー側で使う anon / publishable キー。
 */
export function getSupabaseServerAnonKey(): string {
  return (
    process.env.SUPABASE_ANON_KEY?.trim() ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ??
    ""
  );
}

/** ダッシュボードの Project URL と突き合わせ用（ホストのみ。キーは出さない） */
export function getSupabaseServerUrlHost(): string | null {
  const url = getSupabaseServerUrl();
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}
