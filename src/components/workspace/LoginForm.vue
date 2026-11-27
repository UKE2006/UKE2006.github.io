<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useAuth } from '../../composables/useAuth';
import { withBase } from '../../utils/url';

const { configured, ready, isOwner, email, signIn, signOut } = useAuth();

const form = ref({ email: '', password: '' });
const submitting = ref(false);
const errorMessage = ref('');
const redirectTo = ref('/ddl/');

onMounted(() => {
  const params = new URLSearchParams(window.location.search);
  const redirect = params.get('redirect');
  if (redirect && redirect.startsWith('/') && !redirect.startsWith('//')) {
    // 去掉 base，跳转时再用 withBase 拼回去
    const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
    redirectTo.value = base && redirect.startsWith(base) ? redirect.slice(base.length) || '/' : redirect;
  }
});

const loginTarget = computed(() => withBase(redirectTo.value));

async function handleSubmit() {
  errorMessage.value = '';
  if (!form.value.email.trim() || !form.value.password) {
    errorMessage.value = '请输入邮箱和密码';
    return;
  }
  submitting.value = true;
  try {
    await signIn(form.value.email, form.value.password);
    window.location.assign(loginTarget.value);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登录失败';
  } finally {
    submitting.value = false;
  }
}

async function handleSignOut() {
  await signOut();
  form.value.password = '';
}
</script>

<template>
  <div class="login-card-wrap">
    <div v-if="!configured" class="ws-notice">
      尚未配置 Supabase。请在项目根目录的 <code>.env.local</code> 里填写
      <code>PUBLIC_SUPABASE_URL</code> 和 <code>PUBLIC_SUPABASE_ANON_KEY</code>。
    </div>

    <div v-else-if="!ready" class="ws-card ws-login-card">正在检查登录状态…</div>

    <div v-else-if="isOwner" class="ws-card ws-login-card">
      <p class="eyebrow">SIGNED IN</p>
      <h2>你已登录</h2>
      <p class="ws-muted">当前账号：{{ email }}</p>
      <div class="ws-login-actions">
        <a class="btn btn--primary" :href="withBase('/ddl/')">打开 DDL →</a>
        <button class="btn" type="button" @click="handleSignOut">退出登录</button>
      </div>
    </div>

    <form v-else class="ws-card ws-login-card" @submit.prevent="handleSubmit">
      <p class="eyebrow">OWNER LOGIN</p>
      <h2>站主登录</h2>
      <p class="ws-muted">游客默认可浏览全部内容；登录后才可以新增、编辑和删除。</p>

      <div class="ws-field">
        <label for="login-email">邮箱</label>
        <input id="login-email" v-model="form.email" class="ws-input" type="email" autocomplete="username" placeholder="you@example.com" />
      </div>
      <div class="ws-field">
        <label for="login-password">密码</label>
        <input id="login-password" v-model="form.password" class="ws-input" type="password" autocomplete="current-password" placeholder="••••••••" />
      </div>

      <p v-if="errorMessage" class="ws-error">{{ errorMessage }}</p>

      <button class="btn btn--primary ws-login-submit" type="submit" :disabled="submitting">
        {{ submitting ? '登录中…' : '登录' }}
      </button>
    </form>
  </div>
</template>
