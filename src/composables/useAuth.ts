import { computed, ref } from 'vue';
import type { Session } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from '../lib/supabase';

/**
 * 登录态（模块级单例，所有 Vue island 共享）
 *
 * 站主账号在 Supabase 后台手动创建，注册功能已关闭；
 * 因此"已登录"即可视为站主（真正写权限由数据库 RLS 再兜底）。
 */

const session = ref<Session | null>(null);
const ready = ref(false);
let bootstrapped = false;

function bootstrap() {
  if (bootstrapped) return;
  bootstrapped = true;

  if (!isSupabaseConfigured) {
    ready.value = true;
    return;
  }

  const supabase = getSupabase();
  supabase.auth
    .getSession()
    .then(({ data }) => {
      session.value = data.session;
      ready.value = true;
    })
    .catch(() => {
      ready.value = true;
    });

  supabase.auth.onAuthStateChange((_event, nextSession) => {
    session.value = nextSession;
    ready.value = true;
  });
}

function translateAuthError(message: string): string {
  const text = message.toLowerCase();
  if (text.includes('invalid login credentials')) return '邮箱或密码错误';
  if (text.includes('email not confirmed')) return '邮箱尚未验证，请在 Supabase 后台确认该用户';
  if (text.includes('too many requests')) return '尝试太频繁，稍后再试';
  return message;
}

export function useAuth() {
  bootstrap();

  const isOwner = computed(() => session.value !== null);
  const email = computed(() => session.value?.user?.email ?? '');

  async function signIn(inputEmail: string, password: string) {
    const supabase = getSupabase();
    const { error } = await supabase.auth.signInWithPassword({
      email: inputEmail.trim(),
      password
    });
    if (error) throw new Error(translateAuthError(error.message));
  }

  async function signOut() {
    await getSupabase().auth.signOut();
    session.value = null;
  }

  return {
    configured: isSupabaseConfigured,
    session,
    ready,
    isOwner,
    email,
    signIn,
    signOut
  };
}
