import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Supabase 客户端（单例）
 *
 * 配置来自 .env.local / GitHub Actions 注入的 PUBLIC_* 环境变量：
 *   PUBLIC_SUPABASE_URL
 *   PUBLIC_SUPABASE_ANON_KEY  （只能是 anon/publishable key，绝不能是 service_role）
 *
 * 为什么登录态用 localStorage：Supabase 默认 persistSession + autoRefreshToken，
 * 刷新页面、开新标签页、重开浏览器都会保持登录；需要退出时调用 supabase.auth.signOut()。
 */

const url = (import.meta.env.PUBLIC_SUPABASE_URL ?? '').trim();
const anonKey = (import.meta.env.PUBLIC_SUPABASE_ANON_KEY ?? '').trim();

export const isSupabaseConfigured = Boolean(url && anonKey);

let client: SupabaseClient | null = null;

if (isSupabaseConfigured) {
  client = createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false
    }
  });
} else {
  // 未配置时不抛错，页面展示友好提示；方便还没建 Supabase 时先跑静态页面
  console.warn('[supabase] 未配置 PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_ANON_KEY，工作区数据不可用');
}

export const supabase = client;

export function getSupabase(): SupabaseClient {
  if (!client) {
    throw new Error('尚未配置 Supabase，请先在 .env.local 填写 PUBLIC_SUPABASE_URL 与 PUBLIC_SUPABASE_ANON_KEY');
  }
  return client;
}
