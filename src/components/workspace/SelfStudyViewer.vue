<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { withBase } from '../../utils/url';

const loading = ref(true);
const error = ref('');
const blobUrl = ref('');
const title = ref('自学页面');
let objectUrl = '';

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

onMounted(async () => {
  const path = new URLSearchParams(window.location.search).get('path') || '';
  if (!isSupabaseConfigured) {
    error.value = '尚未配置 Supabase。';
    loading.value = false;
    return;
  }
  if (!path || path.startsWith('http') || path.includes('..')) {
    error.value = '缺少有效的自学页面路径。';
    loading.value = false;
    return;
  }
  try {
    const supabase = getSupabase();
    const publicUrl = supabase.storage.from('course-html').getPublicUrl(path).data.publicUrl;
    const response = await fetch(publicUrl, { signal: AbortSignal.timeout(90000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    let html = await response.text();

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      const parsedTitle = titleMatch[1].replace(/<[^>]+>/g, '').trim();
      if (parsedTitle) {
        title.value = parsedTitle;
        document.title = parsedTitle;
      }
    }

    const baseHref = new URL('.', publicUrl).href;
    const baseTag = `<base href="${escapeAttribute(baseHref)}">`;
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (match) => match + baseTag);
    } else {
      html = baseTag + html;
    }

    objectUrl = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    blobUrl.value = objectUrl;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
});

onUnmounted(() => {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
});
</script>

<template>
  <div class="wrap self-study-page">
    <div class="self-study-head">
      <a class="btn btn--sm" :href="withBase('/courses/')">← 返回课程</a>
      <h1>{{ title }}</h1>
      <span class="ws-muted">自学页面</span>
    </div>

    <div v-if="loading" class="ws-loading">加载自学页面中…</div>
    <div v-else-if="error" class="ws-error">
      加载失败：{{ error }}
      <a :href="withBase('/courses/')">返回课程页</a>
    </div>
    <iframe
      v-show="!loading && !error"
      class="self-study-frame"
      :src="blobUrl"
      title="自学页面"
      sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
      referrerpolicy="no-referrer"
    ></iframe>
  </div>
</template>

<style scoped>
.self-study-page {
  padding-top: 28px;
  padding-bottom: 28px;
}

.self-study-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.self-study-head h1 {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 16px;
  font-weight: 650;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.self-study-frame {
  display: block;
  width: 100%;
  height: calc(100vh - 190px);
  min-height: 540px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: #fff;
}

@media (max-width: 760px) {
  .self-study-frame {
    height: calc(100vh - 220px);
    min-height: 420px;
  }
}
</style>
