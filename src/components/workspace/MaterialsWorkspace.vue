<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import type { Material } from '../../lib/types';

const configured = isSupabaseConfigured;
const { isOwner } = useAuth();

const loading = ref(true);
const loadError = ref('');
const materials = ref<Material[]>([]);
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const uploadModalOpen = ref(false);
const uploadError = ref('');
const uploading = ref(false);
const uploadDraft = ref({ title: '', category: '', description: '', file: null as File | null });
const dragging = ref(false);

const editModalOpen = ref(false);
const editError = ref('');
const savingEdit = ref(false);
const editDraft = ref({ id: '', title: '', category: '', description: '' });

const MAX_FILE_MB = 50;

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

const sortedMaterials = computed(() =>
  [...materials.value].sort((a, b) => b.created_at.localeCompare(a.created_at))
);

const totalSize = computed(() =>
  materials.value.reduce((sum, material) => sum + (material.file_size ?? 0), 0)
);

async function loadMaterials() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const { data, error } = await getSupabase().from('materials').select('*').order('created_at', { ascending: false });
    if (error) throw error;
    materials.value = (data ?? []) as Material[];
  } catch (error) {
    loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}

onMounted(loadMaterials);

function fileUrl(material: Material): string {
  return getSupabase().storage.from('materials').getPublicUrl(material.file_path).data.publicUrl;
}

function extOf(name: string): string {
  const match = String(name || '').match(/\.([A-Za-z0-9]{1,8})$/);
  return match ? match[1].toUpperCase() : 'FILE';
}

function extClass(name: string): string {
  const ext = extOf(name).toLowerCase();
  if (ext === 'pdf') return 'ext-pdf';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'ext-zip';
  if (['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'md', 'txt'].includes(ext)) return 'ext-doc';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'ext-img';
  return '';
}

function formatSize(bytes: number | null): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`;
}

function openUpload() {
  uploadDraft.value = { title: '', category: '', description: '', file: null };
  uploadError.value = '';
  uploadModalOpen.value = true;
}

function closeUpload() {
  if (uploading.value) return;
  uploadModalOpen.value = false;
}

function applyFile(file: File | null) {
  uploadError.value = '';
  if (file && file.size > MAX_FILE_MB * 1024 * 1024) {
    uploadError.value = `文件超过 ${MAX_FILE_MB}MB，请压缩后再上传`;
    uploadDraft.value.file = null;
    return;
  }
  uploadDraft.value.file = file;
  if (file && !uploadDraft.value.title.trim()) {
    uploadDraft.value.title = file.name.replace(/\.[^.]+$/, '');
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0] ?? null;
  input.value = '';
  applyFile(file);
}

function onFileDrop(event: DragEvent) {
  dragging.value = false;
  const file = event.dataTransfer?.files?.[0] ?? null;
  if (file) applyFile(file);
}

async function submitUpload() {
  uploadError.value = '';
  const draft = uploadDraft.value;
  const title = draft.title.trim();
  if (!title) {
    uploadError.value = '请填写资料标题';
    return;
  }
  if (!draft.file) {
    uploadError.value = '请选择文件';
    return;
  }
  uploading.value = true;
  let uploadedPath = '';
  try {
    const file = draft.file;
    const fileExt = extOf(file.name);
    const objectPath = `material-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${fileExt.toLowerCase() === 'file' ? 'bin' : fileExt.toLowerCase()}`;
    const { error: uploadErrorResult } = await getSupabase()
      .storage.from('materials')
      .upload(objectPath, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (uploadErrorResult) throw uploadErrorResult;
    uploadedPath = objectPath;

    const { error } = await getSupabase().from('materials').insert({
      title,
      description: draft.description,
      category: draft.category.trim() || '未分类',
      file_path: objectPath,
      file_name: file.name,
      file_size: file.size,
      mime_type: file.type || null
    });
    if (error) throw error;

    uploadModalOpen.value = false;
    await loadMaterials();
    showToast('资料已上传');
  } catch (error) {
    if (uploadedPath) {
      await getSupabase().storage.from('materials').remove([uploadedPath]);
    }
    uploadError.value = errorText(error);
  } finally {
    uploading.value = false;
  }
}

function openEdit(material: Material) {
  editDraft.value = {
    id: material.id,
    title: material.title,
    category: material.category,
    description: material.description
  };
  editError.value = '';
  editModalOpen.value = true;
}

function closeEdit() {
  if (savingEdit.value) return;
  editModalOpen.value = false;
}

async function saveEdit() {
  editError.value = '';
  const title = editDraft.value.title.trim();
  if (!title) {
    editError.value = '请填写资料标题';
    return;
  }
  savingEdit.value = true;
  try {
    const { error } = await getSupabase()
      .from('materials')
      .update({
        title,
        category: editDraft.value.category.trim() || '未分类',
        description: editDraft.value.description
      })
      .eq('id', editDraft.value.id);
    if (error) throw error;
    editModalOpen.value = false;
    await loadMaterials();
    showToast('资料已更新');
  } catch (error) {
    editError.value = errorText(error);
  } finally {
    savingEdit.value = false;
  }
}

async function deleteMaterial(material: Material) {
  if (!window.confirm(`删除资料「${material.title}」？文件也会一起删除。`)) return;
  try {
    const { error: storageError } = await getSupabase().storage.from('materials').remove([material.file_path]);
    if (storageError) throw storageError;
    const { error } = await getSupabase().from('materials').delete().eq('id', material.id);
    if (error) throw error;
    await loadMaterials();
    showToast('资料已删除');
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
        <p class="ws-summary">{{ materials.length }} 个资料 · 共 {{ formatSize(totalSize) }}</p>
        <div class="ws-toolbar-right">
          <span v-if="!isOwner" class="ws-guest-hint">游客模式 · 资料可直接下载</span>
          <button v-else class="btn btn--primary btn--sm" type="button" @click="openUpload">+ 上传资料</button>
        </div>
      </div>

      <div v-if="loading" class="ws-loading">加载中…</div>
      <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>
      <div v-else-if="materials.length === 0" class="ws-empty">
        <strong>还没有资料</strong>
        {{ isOwner ? '点击右上角「上传资料」，小文件会保存到云端，游客可以下载。' : '站主还没有上传资料。' }}
      </div>

      <div v-else class="mat-list">
        <article v-for="material in sortedMaterials" :key="material.id" class="mat-row">
          <span class="mat-icon" :class="extClass(material.file_name)">{{ extOf(material.file_name) }}</span>
          <div class="mat-body">
            <div class="mat-title">{{ material.title }}</div>
            <p v-if="material.description" class="mat-desc">{{ material.description }}</p>
            <p class="mat-meta">
              <span class="tag">{{ material.category }}</span>
              <span>{{ formatSize(material.file_size) }}</span>
              <span>·</span>
              <span>{{ formatDate(material.created_at) }}</span>
              <span>·</span>
              <span class="mat-filename">{{ material.file_name }}</span>
            </p>
          </div>
          <div class="mat-actions">
            <a class="btn btn--sm" :href="fileUrl(material)" target="_blank" rel="noopener noreferrer">下载</a>
            <template v-if="isOwner">
              <button class="btn btn--sm" type="button" @click="openEdit(material)">编辑</button>
              <button class="btn btn--sm ws-danger-text" type="button" @click="deleteMaterial(material)">删除</button>
            </template>
          </div>
        </article>
      </div>
    </template>

    <!-- 上传弹窗 -->
    <div v-if="uploadModalOpen" class="ws-modal-backdrop" @click.self="closeUpload">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>上传资料</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeUpload">×</button>
        </div>
        <form @submit.prevent="submitUpload">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label for="mat-title">标题 *</label>
              <input id="mat-title" v-model="uploadDraft.title" class="ws-input" maxlength="120" required />
            </div>
            <div class="ws-field">
              <label for="mat-category">分类</label>
              <input id="mat-category" v-model="uploadDraft.category" class="ws-input" maxlength="40" placeholder="例如：课程资料 / 竞赛资料" />
            </div>
            <div class="ws-field">
              <label for="mat-desc">说明（可选）</label>
              <textarea id="mat-desc" v-model="uploadDraft.description" class="ws-textarea" rows="2" maxlength="5000"></textarea>
            </div>
            <div class="ws-field">
              <label>文件 *（≤ {{ MAX_FILE_MB }}MB）</label>
              <label
                class="upload-dropzone"
                :class="{ 'is-dragging': dragging }"
                @dragenter.prevent="dragging = true"
                @dragover.prevent="dragging = true"
                @dragleave.prevent="dragging = false"
                @drop.prevent="onFileDrop"
              >
                <input type="file" hidden @change="onFileChange" />
                <span class="upload-dropzone__name">
                  {{ uploadDraft.file ? uploadDraft.file.name : '点击选择文件，或直接拖到这里' }}
                </span>
                <span v-if="uploadDraft.file" class="upload-dropzone__meta">{{ formatSize(uploadDraft.file.size) }}</span>
                <span v-else class="upload-dropzone__hint">支持任意小文件</span>
              </label>
            </div>
            <p v-if="uploadError" class="ws-error">{{ uploadError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeUpload">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="uploading">{{ uploading ? '上传中…' : '上传' }}</button>
          </div>
        </form>
      </div>
    </div>

    <!-- 编辑弹窗 -->
    <div v-if="editModalOpen" class="ws-modal-backdrop" @click.self="closeEdit">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>编辑资料信息</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeEdit">×</button>
        </div>
        <form @submit.prevent="saveEdit">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label for="mat-edit-title">标题 *</label>
              <input id="mat-edit-title" v-model="editDraft.title" class="ws-input" maxlength="120" required />
            </div>
            <div class="ws-field">
              <label for="mat-edit-category">分类</label>
              <input id="mat-edit-category" v-model="editDraft.category" class="ws-input" maxlength="40" />
            </div>
            <div class="ws-field">
              <label for="mat-edit-desc">说明</label>
              <textarea id="mat-edit-desc" v-model="editDraft.description" class="ws-textarea" rows="2" maxlength="5000"></textarea>
            </div>
            <p v-if="editError" class="ws-error">{{ editError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeEdit">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="savingEdit">{{ savingEdit ? '保存中…' : '保存' }}</button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="toast" class="ws-toast">{{ toast }}</div>
  </div>
</template>
