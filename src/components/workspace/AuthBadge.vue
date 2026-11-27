<script setup lang="ts">
import { computed } from 'vue';
import { useAuth } from '../../composables/useAuth';
import { withBase } from '../../utils/url';

const { configured, ready, isOwner, email, signOut } = useAuth();

const loginHref = computed(() => {
  const redirect = typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/ddl/';
  return withBase(`/login/?redirect=${encodeURIComponent(redirect)}`);
});

async function handleSignOut() {
  await signOut();
  if (typeof window !== 'undefined') window.location.reload();
}
</script>

<template>
  <div class="ws-auth">
    <span v-if="!configured" class="ws-auth__guest">后端未配置</span>
    <span v-else-if="!ready" class="ws-auth__guest">检查登录状态…</span>
    <template v-else-if="isOwner">
      <span class="ws-auth__owner">站主 · {{ email }}</span>
      <button class="ws-auth__button" type="button" @click="handleSignOut">退出</button>
    </template>
    <a v-else class="ws-auth__login" :href="loginHref">站主登录</a>
  </div>
</template>
