<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { marked } from 'marked';
import markedKatex from 'marked-katex-extension';
import DOMPurify from 'dompurify';
import 'katex/dist/katex.min.css';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import { withBase } from '../../utils/url';
import type { Note } from '../../lib/types';

marked.use(
  markedKatex({
    throwOnError: false,
    nonStandard: true
  })
);

const configured = isSupabaseConfigured;
const { isOwner } = useAuth();

const loading = ref(true);
const loadError = ref('');
const notes = ref<Note[]>([]);
const search = ref('');
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const note = ref<Note | null>(null);
const noteLoading = ref(false);
const noteError = ref('');
const detailId = ref('');

const editorOpen = ref(false);
const editorError = ref('');
const savingNote = ref(false);
const uploadingImage = ref(false);
const editorTextarea = ref<HTMLTextAreaElement | null>(null);
const draft = ref({
  id: '',
  title: '',
  summary: '',
  content: '',
  tags: '',
  published: true
});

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
  if (/row-level security|permission denied|42501|new row violates/i.test(message)) {
    return '没有权限：请确认已用站主账号登录';
  }
  return message;
}

/* ------------------------------------------------------------------ */
/* Markdown / KaTeX                                                    */
/* ------------------------------------------------------------------ */

function renderMarkdown(markdown: string): string {
  const raw = marked.parse(markdown || '', { async: false }) as string;
  const clean = DOMPurify.sanitize(raw, { ADD_ATTR: ['target', 'rel'] });
  // 外部链接新标签页打开
  return clean.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ');
}

const renderedNoteHtml = computed(() => (note.value ? renderMarkdown(note.value.content_md) : ''));
const previewHtml = computed(() => renderMarkdown(draft.value.content));

/* ------------------------------------------------------------------ */
/* 数据加载 / 路由                                                     */
/* ------------------------------------------------------------------ */

const filteredNotes = computed(() => {
  const keyword = search.value.trim().toLowerCase();
  if (!keyword) return notes.value;
  return notes.value.filter((item) => {
    const haystack = [item.title, item.summary, ...(item.tags ?? [])].join(' ').toLowerCase();
    return haystack.includes(keyword);
  });
});

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
}

function tagsText(noteItem: Note): string {
  return (noteItem.tags ?? []).join('、');
}

async function loadNotes() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const { data, error } = await getSupabase()
      .from('notes')
      .select('id,title,summary,tags,published,created_at,updated_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    notes.value = (data ?? []) as Note[];
  } catch (error) {
    loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}

async function loadNote(id: string) {
  noteLoading.value = true;
  noteError.value = '';
  try {
    const { data, error } = await getSupabase().from('notes').select('*').eq('id', id).single();
    if (error) throw error;
    note.value = data as Note;
  } catch {
    note.value = null;
    noteError.value = '笔记不存在，或者还没有公开。';
  } finally {
    noteLoading.value = false;
  }
}

function syncFromUrl() {
  const id = new URLSearchParams(window.location.search).get('id') || '';
  if (!id) {
    detailId.value = '';
    note.value = null;
    return;
  }
  if (id === detailId.value && note.value) return;
  detailId.value = id;
  void loadNote(id);
}

function openNote(id: string) {
  history.pushState({}, '', `${withBase('/notes/')}?id=${encodeURIComponent(id)}`);
  detailId.value = id;
  void loadNote(id);
}

function backToList() {
  history.pushState({}, '', withBase('/notes/'));
  detailId.value = '';
  note.value = null;
}

onMounted(() => {
  void loadNotes();
  window.addEventListener('popstate', syncFromUrl);
  syncFromUrl();
});
onUnmounted(() => {
  window.removeEventListener('popstate', syncFromUrl);
});

/* ------------------------------------------------------------------ */
/* 编辑器                                                              */
/* ------------------------------------------------------------------ */

function emptyDraft() {
  return {
    id: '',
    title: '',
    summary: '',
    content: '',
    tags: '',
    published: true
  };
}

function openCreate() {
  if (!isOwner.value) return;
  draft.value = emptyDraft();
  editorError.value = '';
  editorOpen.value = true;
  nextTick(() => editorTextarea.value?.focus());
}

async function openEdit(noteItem: Note) {
  if (!isOwner.value) return;
  let full = noteItem;
  if (!('content_md' in noteItem) || noteItem.content_md == null) {
    const { data, error } = await getSupabase().from('notes').select('*').eq('id', noteItem.id).single();
    if (error || !data) {
      showToast(errorText(error));
      return;
    }
    full = data as Note;
  }
  draft.value = {
    id: full.id,
    title: full.title,
    summary: full.summary,
    content: full.content_md,
    tags: (full.tags ?? []).join(', '),
    published: full.published
  };
  editorError.value = '';
  editorOpen.value = true;
  nextTick(() => editorTextarea.value?.focus());
}

function closeEditor() {
  if (savingNote.value || uploadingImage.value) return;
  editorOpen.value = false;
}

function parseTags(value: string): string[] {
  return Array.from(
    new Set(
      value
        .split(/[,，、\s]+/)
        .map((tag) => tag.trim())
        .filter(Boolean)
    )
  ).slice(0, 20);
}

async function saveNote() {
  editorError.value = '';
  const title = draft.value.title.trim();
  if (!title) {
    editorError.value = '请填写标题';
    return;
  }
  savingNote.value = true;
  try {
    const supabase = getSupabase();
    const payload = {
      title,
      summary: draft.value.summary.trim(),
      content_md: draft.value.content,
      tags: parseTags(draft.value.tags),
      published: draft.value.published
    };
    let noteId = draft.value.id;
    if (noteId) {
      const { error } = await supabase.from('notes').update(payload).eq('id', noteId);
      if (error) throw error;
    } else {
      const { data, error } = await supabase.from('notes').insert(payload).select('id').single();
      if (error) throw error;
      noteId = (data as { id: string }).id;
    }
    editorOpen.value = false;
    await loadNotes();
    openNote(noteId);
    showToast(draft.value.published ? '笔记已保存并公开' : '草稿已保存');
  } catch (error) {
    editorError.value = errorText(error);
  } finally {
    savingNote.value = false;
  }
}

async function deleteNote(noteItem: Note) {
  if (!window.confirm(`删除笔记「${noteItem.title}」？`)) return;
  try {
    const { error } = await getSupabase().from('notes').delete().eq('id', noteItem.id);
    if (error) throw error;
    if (detailId.value === noteItem.id) backToList();
    await loadNotes();
    showToast('笔记已删除');
  } catch (error) {
    showToast(errorText(error));
  }
}

/* ------------------------------------------------------------------ */
/* 编辑插入 / 图片上传                                                  */
/* ------------------------------------------------------------------ */

function insertText(text: string) {
  const textarea = editorTextarea.value;
  if (!textarea) {
    draft.value.content += text;
    return;
  }
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const content = draft.value.content;
  draft.value.content = content.slice(0, start) + text + content.slice(end);
  nextTick(() => {
    textarea.focus();
    textarea.selectionStart = textarea.selectionEnd = start + text.length;
  });
}

function insertWrapped(prefix: string, suffix: string, placeholder: string) {
  const textarea = editorTextarea.value;
  if (!textarea) {
    insertText(prefix + placeholder + suffix);
    return;
  }
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const selected = draft.value.content.slice(start, end) || placeholder;
  insertText(prefix + selected + suffix);
}

function insertBlockMath() {
  insertText('\n$$\n\n$$\n');
}

async function uploadImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('只能上传图片文件');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('图片不能超过 10MB');
  }
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const objectPath = `note-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await getSupabase()
    .storage.from('note-images')
    .upload(objectPath, file, { contentType: file.type || 'image/png', upsert: false });
  if (error) throw error;
  return getSupabase().storage.from('note-images').getPublicUrl(objectPath).data.publicUrl;
}

async function onImageFile(file: File | null | undefined) {
  if (!file) return;
  uploadingImage.value = true;
  editorError.value = '';
  try {
    const url = await uploadImage(file);
    insertText(`\n![${file.name.replace(/\.[^.]+$/, '')}](${url})\n`);
    showToast('图片已插入');
  } catch (error) {
    editorError.value = errorText(error);
  } finally {
    uploadingImage.value = false;
  }
}

async function onImageInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  await onImageFile(file);
}

async function onEditorDrop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files ?? []);
  const image = files.find((file) => file.type.startsWith('image/'));
  if (image) await onImageFile(image);
}
</script>

<template>
  <div class="wrap ws-page">
    <div v-if="!configured" class="ws-notice">
      尚未配置 Supabase。请在项目根目录的 <code>.env.local</code> 里填写
      <code>PUBLIC_SUPABASE_URL</code> 和 <code>PUBLIC_SUPABASE_ANON_KEY</code>，然后重启开发服务器。
    </div>

    <template v-else>
      <!-- 列表 -->
      <template v-if="!detailId">
        <div class="ws-toolbar">
          <p class="ws-summary">{{ notes.length }} 篇笔记</p>
          <div class="ws-toolbar-right">
            <input v-if="notes.length > 0" v-model="search" class="ws-input note-search" type="search" placeholder="搜索标题 / 摘要 / 标签" aria-label="搜索笔记" />
            <span v-if="!isOwner" class="ws-guest-hint">游客模式 · 登录后可写笔记</span>
            <button v-else class="btn btn--primary btn--sm" type="button" @click="openCreate">+ 新建笔记</button>
          </div>
        </div>

        <div v-if="loading" class="ws-loading">加载中…</div>
        <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>
        <div v-else-if="notes.length === 0" class="ws-empty">
          <strong>还没有笔记</strong>
          {{ isOwner ? '点击右上角「新建笔记」开始写第一篇，支持 Markdown、公式和图片。' : '站主还没有发布笔记。' }}
        </div>
        <div v-else-if="filteredNotes.length === 0" class="ws-empty">没有匹配的笔记。</div>

        <div v-else class="note-list">
          <article v-for="item in filteredNotes" :key="item.id" class="note-card">
            <div class="note-card__head">
              <button class="note-card__title" type="button" @click="openNote(item.id)">{{ item.title }}</button>
              <span v-if="!item.published" class="note-draft">草稿</span>
            </div>
            <p v-if="item.summary" class="note-card__summary">{{ item.summary }}</p>
            <div class="note-card__meta">
              <time>{{ formatDate(item.created_at) }}</time>
              <span v-if="item.tags?.length" class="note-card__tags">{{ tagsText(item) }}</span>
            </div>
            <div v-if="isOwner" class="note-card__actions">
              <button class="btn btn--sm" type="button" @click="openEdit(item)">编辑</button>
              <button class="btn btn--sm ws-danger-text" type="button" @click="deleteNote(item)">删除</button>
            </div>
          </article>
        </div>
      </template>

      <!-- 详情 -->
      <template v-else>
        <div class="note-detail-top">
          <button class="btn btn--sm" type="button" @click="backToList">← 返回笔记列表</button>
          <div v-if="isOwner && note" class="note-detail-actions">
            <button class="btn btn--sm" type="button" @click="openEdit(note)">编辑笔记</button>
            <button class="btn btn--sm ws-danger-text" type="button" @click="deleteNote(note)">删除</button>
          </div>
        </div>

        <div v-if="noteLoading" class="ws-loading">加载中…</div>
        <div v-else-if="noteError" class="ws-error">{{ noteError }}</div>

        <article v-else-if="note" class="note-detail">
          <header class="note-detail-head">
            <div>
              <h2 class="note-detail-title">{{ note.title }}</h2>
              <p class="note-detail-meta">
                <time>{{ formatDate(note.created_at) }}</time>
                <span v-if="!note.published" class="note-draft">草稿</span>
                <span v-if="note.tags?.length">{{ tagsText(note) }}</span>
              </p>
              <p v-if="note.summary" class="note-detail-summary">{{ note.summary }}</p>
            </div>
          </header>
          <div v-if="note.content_md.trim()" class="note-content" v-html="renderedNoteHtml"></div>
          <p v-else class="ws-muted">这篇笔记还没有正文。</p>
        </article>
      </template>
    </template>

    <!-- 编辑器 -->
    <div v-if="editorOpen" class="ws-modal-backdrop" @click.self="closeEditor">
      <div class="ws-modal ws-modal--wide note-editor-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ draft.id ? '编辑笔记' : '新建笔记' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeEditor">×</button>
        </div>
        <form @submit.prevent="saveNote">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label for="note-title">标题 *</label>
              <input id="note-title" v-model="draft.title" class="ws-input" maxlength="160" required placeholder="笔记标题" />
            </div>
            <div class="ws-field-row">
              <div class="ws-field">
                <label for="note-summary">摘要（可选，显示在列表）</label>
                <input id="note-summary" v-model="draft.summary" class="ws-input" maxlength="240" />
              </div>
              <div class="ws-field">
                <label for="note-tags">标签（逗号或空格分隔）</label>
                <input id="note-tags" v-model="draft.tags" class="ws-input" maxlength="160" placeholder="算法, 复习" />
              </div>
            </div>

            <div class="note-editor-toolbar">
              <button class="btn btn--sm" type="button" @click="insertWrapped('**', '**', '粗体')">粗体</button>
              <button class="btn btn--sm" type="button" @click="insertWrapped('*', '*', '斜体')">斜体</button>
              <button class="btn btn--sm" type="button" @click="insertWrapped('`', '`', '代码')">行内代码</button>
              <button class="btn btn--sm" type="button" @click="insertWrapped('\n```\n', '\n```\n', '代码块')">代码块</button>
              <button class="btn btn--sm" type="button" @click="insertWrapped('[', '](https://)', '链接文字')">链接</button>
              <button class="btn btn--sm" type="button" @click="insertWrapped('$', '$', 'x^2')">行内公式</button>
              <button class="btn btn--sm" type="button" @click="insertBlockMath">块公式</button>
              <label class="btn btn--sm note-image-label">
                {{ uploadingImage ? '上传中…' : '插入图片' }}
                <input type="file" accept="image/*" hidden :disabled="uploadingImage" @change="onImageInput" />
              </label>
              <label class="note-publish">
                <input v-model="draft.published" type="checkbox" /> 公开
              </label>
            </div>

            <div class="note-editor-layout">
              <div class="note-editor-pane">
                <span class="note-editor-pane__label">Markdown</span>
                <textarea
                  ref="editorTextarea"
                  v-model="draft.content"
                  class="note-editor-textarea"
                  placeholder="支持 Markdown、$行内公式$、$$块公式$$，图片可直接拖入"
                  @dragover.prevent
                  @drop.prevent="onEditorDrop"
                ></textarea>
              </div>
              <div class="note-editor-pane">
                <span class="note-editor-pane__label">预览</span>
                <div class="note-content note-editor-preview" v-html="previewHtml"></div>
              </div>
            </div>
            <p class="ws-hint">图片会直接上传到 Supabase Storage；公式使用 KaTeX 渲染。</p>
            <p v-if="editorError" class="ws-error">{{ editorError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeEditor">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="savingNote || uploadingImage">
              {{ savingNote ? '保存中…' : '保存' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="toast" class="ws-toast">{{ toast }}</div>
  </div>
</template>
