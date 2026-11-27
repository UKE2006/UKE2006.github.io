<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { withBase } from '../../utils/url';

const loading = ref(true);
const error = ref('');
const blobUrl = ref('');
const title = ref('自学页面');
const viewerShell = ref<HTMLElement | null>(null);
let objectUrl = '';

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await viewerShell.value?.requestFullscreen();
    }
  } catch {
    /* 浏览器不支持时忽略 */
  }
}

/**
 * 把 HTML 里的相对资源地址改成 storage 的绝对地址。
 * 注意不要用 <base>：base 会把目录里的 href="#s2" 锚点也解析到 storage 路径，
 * 点击目录就会请求存储根路径并报 InvalidKey。
 */
function rewriteRelativeUrls(html: string, publicUrl: string): string {
  const baseUrl = new URL('.', publicUrl);
  const absolute = (value: string): string => {
    const trimmed = value.trim();
    if (!trimmed || trimmed.startsWith('#') || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed)) {
      return value;
    }
    try {
      return new URL(trimmed, baseUrl).href;
    } catch {
      return value;
    }
  };

  const doc = new DOMParser().parseFromString(html, 'text/html');

  for (const element of Array.from(doc.querySelectorAll('[src]'))) {
    const value = element.getAttribute('src');
    if (value) element.setAttribute('src', absolute(value));
    const srcset = element.getAttribute('srcset');
    if (srcset) element.setAttribute('srcset', rewriteSrcset(srcset, absolute));
  }
  for (const element of Array.from(doc.querySelectorAll('[poster]'))) {
    const value = element.getAttribute('poster');
    if (value) element.setAttribute('poster', absolute(value));
  }
  for (const element of Array.from(doc.querySelectorAll('link[href]'))) {
    const rel = (element.getAttribute('rel') || '').toLowerCase();
    if (rel.includes('stylesheet') || rel.includes('icon') || rel.includes('preload')) {
      const value = element.getAttribute('href');
      if (value) element.setAttribute('href', absolute(value));
    }
  }
  for (const element of Array.from(doc.querySelectorAll('a[href]'))) {
    const value = element.getAttribute('href');
    if (value && !value.startsWith('#')) element.setAttribute('href', absolute(value));
  }

  // 沙箱 iframe 中原生 #锚点跳转不可用，注入一个点击代理用 scrollIntoView 处理目录链接
  const anchorScript = doc.createElement('script');
  anchorScript.textContent = `(function () {
  function jump(event) {
    var link = event.target && event.target.closest ? event.target.closest('a[href^="#"]') : null;
    if (!link) return;
    var href = link.getAttribute('href');
    if (!href || href === '#') return;
    var id = href.slice(1);
    var target = document.getElementById(id) || document.getElementsByName(id)[0];
    if (!target) return;
    event.preventDefault();
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  document.addEventListener('click', jump, true);
})();`;
  doc.body.appendChild(anchorScript);

  const doctype = /<!doctype[^>]*>/i.exec(html)?.[0] || '<!doctype html>';
  return `${doctype}\n${doc.documentElement.outerHTML}`;
}

function rewriteSrcset(value: string, absolute: (url: string) => string): string {
  return value
    .split(',')
    .map((part) => {
      const pieces = part.trim().split(/\s+/);
      if (pieces.length === 0) return part;
      pieces[0] = absolute(pieces[0]);
      return pieces.join(' ');
    })
    .join(', ');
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

    html = rewriteRelativeUrls(html, publicUrl);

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
  <div ref="viewerShell" class="self-study-page">
    <div class="self-study-head">
      <a class="btn btn--sm" :href="withBase('/courses/')">← 返回课程</a>
      <h1>{{ title }}</h1>
      <span class="ws-muted">自学页面</span>
      <button class="btn btn--sm" type="button" @click="toggleFullscreen">全屏</button>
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
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  padding: 10px 16px 14px;
  gap: 8px;
}

.self-study-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  flex: 0 0 auto;
}

.self-study-head h1 {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 15px;
  font-weight: 650;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.self-study-frame {
  display: block;
  flex: 1 1 auto;
  width: 100%;
  min-height: 0;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: #fff;
}

@media (max-width: 760px) {
  .self-study-page {
    padding: 8px;
    gap: 6px;
  }

  .self-study-head {
    gap: 6px;
  }

  .self-study-head h1 {
    font-size: 13px;
  }

  .self-study-head .ws-muted {
    display: none;
  }
}
</style>
