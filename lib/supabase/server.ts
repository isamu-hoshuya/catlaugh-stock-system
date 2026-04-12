import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServerAnonKey, getSupabaseServerUrl } from "./env";

/**
 * Server Components / Route Handlers 用の匿名クライアント。
 * 認証セッションは使わない読み取り中心のプロトタイプ向け。
 *
 * URL/キーは lib/supabase/env.ts で解決（SUPABASE_* または NEXT_PUBLIC_SUPABASE_*）。
 */
export function createSupabaseServerClient(): SupabaseClient {
  const url = getSupabaseServerUrl();
  const key = getSupabaseServerAnonKey();
  if (!url || !key) {
    throw new Error(
      "SUPABASE_URL / SUPABASE_ANON_KEY、または NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY を .env.local に設定してください。",
    );
  }
  return createClient(url, key);
}
