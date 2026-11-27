/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Supabase 项目 URL，例如 https://xxxx.supabase.co */
  readonly PUBLIC_SUPABASE_URL: string;
  /** Supabase anon / publishable key（公开密钥，配合 RLS 使用） */
  readonly PUBLIC_SUPABASE_ANON_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
