<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import type { LinkItem } from '../../lib/types';

const configured = isSupabaseConfigured;
const { isOwner } = useAuth();

const loading = ref(true);
const loadError = ref('');
const links = ref<LinkItem[]>([]);
const linksReady = ref(true);
const setupError = ref('');
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const modalOpen = ref(false);
const editingId = ref('');
const formError = ref('');
const saving = ref(false);
const draft = ref({ title: '', url: '', description: '', category: '' });

function showToast(message: string) {
  toast.value = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = '';
  }, 2600);
}

function errorText(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error);
  if (/duplicate key|23505|links_url_unique/i.test(message)) return '这个链接已经存在';
  if (/row-level security|permission denied|42501|new row violates/i.test(message)) {
    return '没有权限：请确认已用站主账号登录';
  }
  return message;
}

function isMissingTable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code: unknown }).code) : '';
  const message = 'message' in error ? String((error as { message: unknown }).message) : '';
  return code === 'PGRST205' || /does not exist|schema cache/i.test(message);
}

function categoryOf(item: LinkItem): string {
  return item.category?.trim() || '未分类';
}

const groupedLinks = computed(() => {
  const groups: { category: string; links: LinkItem[] }[] = [];
  for (const item of links.value) {
    const category = categoryOf(item);
    let group = groups.find((entry) => entry.category === category);
    if (!group) {
      group = { category, links: [] };
      groups.push(group);
    }
    group.links.push(item);
  }
  return groups;
});

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

async function loadLinks() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const { data, error } = await getSupabase()
      .from('links')
      .select('*')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissingTable(error)) {
        linksReady.value = false;
        setupError.value = String((error as { message?: unknown }).message ?? error);
        links.value = [];
        return;
      }
      throw error;
    }
    linksReady.value = true;
    setupError.value = '';
    links.value = (data ?? []) as LinkItem[];
  } catch (error) {
    if (isMissingTable(error)) {
      linksReady.value = false;
      setupError.value = String((error as { message?: unknown }).message ?? error);
    } else {
      loadError.value = errorText(error);
    }
  } finally {
    loading.value = false;
  }
}

onMounted(loadLinks);

function openCreate() {
  draft.value = { title: '', url: '', description: '', category: groupedLinks.value[0]?.category ?? '' };
  editingId.value = '';
  formError.value = '';
  modalOpen.value = true;
}

function openEdit(item: LinkItem) {
  draft.value = {
    title: item.title,
    url: item.url,
    description: item.description,
    category: categoryOf(item)
  };
  editingId.value = item.id;
  formError.value = '';
  modalOpen.value = true;
}

function closeModal() {
  if (saving.value) return;
  modalOpen.value = false;
}

async function saveLink() {
  formError.value = '';
  const title = draft.value.title.trim();
  const url = draft.value.url.trim();
  if (!title || !url) {
    formError.value = '请填写标题和链接';
    return;
  }
  try {
    const parsed = new URL(url);
    if (!/^https?:$/i.test(parsed.protocol)) throw new Error('only http');
  } catch {
    formError.value = '链接格式不正确，需要以 http:// 或 https:// 开头';
    return;
  }

  saving.value = true;
  try {
    const supabase = getSupabase();
    const payload = {
      title,
      url,
      description: draft.value.description.trim(),
      category: draft.value.category.trim() || '未分类'
    };
    if (editingId.value) {
      const { error } = await supabase.from('links').update(payload).eq('id', editingId.value);
      if (error) throw error;
      showToast('链接已更新');
    } else {
      const maxOrder = links.value.length > 0 ? Math.max(...links.value.map((item) => item.sort_order)) : 0;
      const { error } = await supabase.from('links').insert({ ...payload, sort_order: maxOrder + 10 });
      if (error) throw error;
      showToast('链接已添加');
    }
    modalOpen.value = false;
    await loadLinks();
  } catch (error) {
    formError.value = errorText(error);
  } finally {
    saving.value = false;
  }
}

async function deleteLink(item: LinkItem) {
  if (!window.confirm(`删除链接「${item.title}」？`)) return;
  try {
    const { error } = await getSupabase().from('links').delete().eq('id', item.id);
    if (error) throw error;
    await loadLinks();
    showToast('链接已删除');
  } catch (error) {
    showToast(errorText(error));
  }
}

async function moveLink(item: LinkItem, direction: -1 | 1) {
  if (!isOwner.value) return;
  const group = groupedLinks.value.find((entry) => entry.category === categoryOf(item));
  if (!group) return;
  const index = group.links.findIndex((entry) => entry.id === item.id);
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= group.links.length) return;

  const reordered = [...group.links];
  [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
  const base = Math.min(...group.links.map((entry) => entry.sort_order));

  try {
    const supabase = getSupabase();
    for (let position = 0; position < reordered.length; position += 1) {
      const { error } = await supabase
        .from('links')
        .update({ sort_order: base + position * 10 })
        .eq('id', reordered[position].id);
      if (error) throw error;
    }
    await loadLinks();
    showToast('顺序已调整');
  } catch (error) {
    showToast(errorText(error));
  }
}
</script>

<template>
  <div class="wrap ws-page">
    <div v-if="!configured" class="ws-notice">
      尚未配置 Supabase。请在项目根目录的 <code>.env.local</code> 里填写
      <code>PUBLIC_SUPABASE_URL</code> 和 <code>PUBLIC_SUPABASE_ANON_KEY</code>，然后重启开发服务器。
    </div>

    <template v-else>
      <div class="ws-toolbar">
        <p class="ws-summary">{{ links.length }} 个链接</p>
        <div class="ws-toolbar-right">
          <span v-if="!isOwner" class="ws-guest-hint">游客模式 · 登录后可编辑</span>
          <button v-else class="btn btn--primary btn--sm" type="button" @click="openCreate">+ 新建链接</button>
        </div>
      </div>

      <div v-if="loading" class="ws-loading">加载中…</div>
      <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>

      <template v-else>
        <div v-if="isOwner && !linksReady" class="ws-notice">
          链接数据表还没创建：{{ setupError }}。
          请在 Supabase SQL Editor 执行
          <code>supabase/migrations/20261201_links.sql</code>
          （包含建表、RLS、授权和初始链接），然后刷新页面。其他板块不受影响。
        </div>

        <div v-if="links.length === 0" class="ws-empty">
          <strong>还没有链接</strong>
          {{ isOwner ? (linksReady ? '点击右上角「新建链接」添加常用网站。' : '先在 Supabase 执行迁移 SQL，刷新后会自动带出初始链接。') : '站主还没有添加链接。' }}
        </div>

        <div v-else class="link-groups">
          <section v-for="group in groupedLinks" :key="group.category" class="link-group">
            <h2 class="link-group__title">{{ group.category }}</h2>
            <div class="link-grid">
              <article v-for="item in group.links" :key="item.id" class="link-card">
                <a class="link-card__main" :href="item.url" target="_blank" rel="noopener noreferrer">
                  <span class="link-card__title">{{ item.title }}</span>
                  <span class="link-card__host">{{ hostOf(item.url) }}</span>
                  <p v-if="item.description" class="link-card__desc">{{ item.description }}</p>
                </a>
                <div v-if="isOwner" class="link-card__actions">
                  <button class="link-move" type="button" title="上移" aria-label="上移" @click="moveLink(item, -1)">↑</button>
                  <button class="link-move" type="button" title="下移" aria-label="下移" @click="moveLink(item, 1)">↓</button>
                  <button class="btn btn--sm" type="button" @click="openEdit(item)">编辑</button>
                  <button class="btn btn--sm ws-danger-text" type="button" @click="deleteLink(item)">删除</button>
                </div>
              </article>
            </div>
          </section>
        </div>
      </template>
    </template>

    <div v-if="modalOpen" class="ws-modal-backdrop" @click.self="closeModal">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ editingId ? '编辑链接' : '新建链接' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeModal">×</button>
        </div>
        <form @submit.prevent="saveLink">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label for="link-title">标题 *</label>
              <input id="link-title" v-model="draft.title" class="ws-input" maxlength="80" required placeholder="例如：QOJ" />
            </div>
            <div class="ws-field">
              <label for="link-url">链接 *</label>
              <input id="link-url" v-model="draft.url" class="ws-input" type="url" required placeholder="https://..." />
            </div>
            <div class="ws-field-row">
              <div class="ws-field">
                <label for="link-category">分类</label>
                <input id="link-category" v-model="draft.category" class="ws-input" maxlength="40" list="link-category-options" placeholder="例如：东南大学相关" />
                <datalist id="link-category-options">
                  <option v-for="group in groupedLinks" :key="group.category" :value="group.category"></option>
                </datalist>
              </div>
              <div class="ws-field">
                <label for="link-desc">说明（可选）</label>
                <input id="link-desc" v-model="draft.description" class="ws-input" maxlength="200" />
              </div>
            </div>
            <p v-if="formError" class="ws-error">{{ formError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeModal">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="saving">{{ saving ? '保存中…' : '保存' }}</button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="toast" class="ws-toast">{{ toast }}</div>
  </div>
</template>
