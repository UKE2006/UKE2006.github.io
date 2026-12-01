<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import { withBase } from '../../utils/url';
import LinkedText from '../LinkedText.vue';
import type { DdlItem, DdlKind, DdlStatus } from '../../lib/types';

const configured = isSupabaseConfigured;
const { ready, isOwner, email } = useAuth();

const items = ref<DdlItem[]>([]);
const paths = ref<Record<string, string>>({});
const loading = ref(true);
const loadError = ref('');
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const search = ref('');
const kindFilter = ref<'all' | DdlKind>('all');
const collapsed = ref<Record<string, boolean>>({ done: true });

const formOpen = ref(false);
const editingId = ref<string | null>(null);
const saving = ref(false);
const formError = ref('');
const form = ref({
  kind: 'homework' as DdlKind,
  title: '',
  dueLocal: '',
  notes: '',
  folderPath: ''
});

const loginHref = withBase(`/login/?redirect=${encodeURIComponent('/ddl/')}`);

const KIND_FILTERS = [
  { value: 'all' as const, label: '全部' },
  { value: 'homework' as const, label: '作业' },
  { value: 'event' as const, label: '事件' }
];

const STATUS_META: Record<DdlStatus, { label: string; className: string }> = {
  todo: { label: '未完成', className: 'is-todo' },
  unsubmitted: { label: '未提交', className: 'is-unsubmitted' },
  done: { label: '已完成', className: 'is-done' }
};

const GROUP_DEFS = [
  { key: 'overdue', title: '已逾期', toneClass: 'is-danger' },
  { key: 'today', title: '今天截止', toneClass: 'is-danger' },
  { key: 'week', title: '未来 7 天', toneClass: 'is-warn' },
  { key: 'later', title: '以后', toneClass: '' },
  { key: 'done', title: '已完成', toneClass: '' }
];

function showToast(message: string) {
  toast.value = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = '';
  }, 2400);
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

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

const WEEK_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '时间无效';
  return `${date.getMonth() + 1}月${date.getDate()}日 ${WEEK_LABELS[date.getDay()]} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function defaultDueLocal(): string {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  date.setHours(23, 59, 0, 0);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function statusMeta(item: DdlItem) {
  return STATUS_META[item.status] ?? STATUS_META.todo;
}

function kindLabel(item: DdlItem): string {
  return item.kind === 'homework' ? '作业' : '事件';
}

function dueInfo(item: DdlItem): { group: string; label: string; tone: string } {
  if (item.status === 'done') return { group: 'done', label: '已完成', tone: 'success' };
  const due = new Date(item.due_at);
  const now = new Date();
  if (Number.isNaN(due.getTime())) return { group: 'later', label: '未设置', tone: 'normal' };

  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diff = due.getTime() - now.getTime();
  const days = Math.round((startOfDay(due) - startOfDay(now)) / 86400000);

  if (diff < 0) {
    const overdueDays = Math.max(1, Math.ceil(-diff / 86400000));
    return { group: 'overdue', label: `已逾期 ${overdueDays} 天`, tone: 'danger' };
  }
  if (days === 0) {
    return { group: 'today', label: `今天 ${pad(due.getHours())}:${pad(due.getMinutes())}`, tone: 'danger' };
  }
  if (days === 1) return { group: 'week', label: '明天截止', tone: 'warn' };
  if (days <= 7) return { group: 'week', label: `剩 ${days} 天`, tone: 'warn' };
  return { group: 'later', label: `剩 ${days} 天`, tone: 'normal' };
}

function nextStatus(item: DdlItem): DdlStatus {
  if (item.kind === 'homework') {
    if (item.status === 'todo') return 'unsubmitted';
    if (item.status === 'unsubmitted') return 'done';
    return 'todo';
  }
  return item.status === 'done' ? 'todo' : 'done';
}

function nextStatusHint(item: DdlItem): string {
  return `当前：${statusMeta(item).label}，点击切换为「${STATUS_META[nextStatus(item)].label}」`;
}

const filteredItems = computed(() => {
  const query = search.value.trim().toLowerCase();
  return items.value.filter((item) => {
    if (kindFilter.value !== 'all' && item.kind !== kindFilter.value) return false;
    if (!query) return true;
    return [item.title, item.notes].some((value) =>
      String(value ?? '').toLowerCase().includes(query)
    );
  });
});

const groups = computed(() => {
  const map: Record<string, DdlItem[]> = { overdue: [], today: [], week: [], later: [], done: [] };
  for (const item of filteredItems.value) {
    const key = dueInfo(item).group;
    (map[key] ?? map.later).push(item);
  }
  for (const list of Object.values(map)) {
    list.sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
  }
  return map;
});

const visibleGroups = computed(() =>
  GROUP_DEFS.map((def) => ({ ...def, items: groups.value[def.key] ?? [] })).filter(
    (group) => group.items.length > 0
  )
);

const totalCount = computed(() => items.value.length);
const activeCount = computed(() => items.value.filter((item) => item.status !== 'done').length);

function isCollapsed(key: string): boolean {
  return collapsed.value[key] === true;
}

function toggleGroup(key: string) {
  collapsed.value = { ...collapsed.value, [key]: !collapsed.value[key] };
}

async function loadItems() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const { data, error } = await getSupabase()
      .from('ddl_items')
      .select('*')
      .order('due_at', { ascending: true });
    if (error) throw error;
    items.value = (data ?? []) as DdlItem[];
  } catch (error) {
    loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}

async function loadPaths() {
  if (!isOwner.value || !configured) {
    paths.value = {};
    return;
  }
  try {
    const { data, error } = await getSupabase().from('ddl_private').select('ddl_id, folder_path');
    if (error) return;
    const map: Record<string, string> = {};
    for (const row of (data ?? []) as { ddl_id: string; folder_path: string }[]) {
      map[row.ddl_id] = row.folder_path;
    }
    paths.value = map;
  } catch {
    /* 私有路径加载失败时保持为空 */
  }
}

async function refreshAll() {
  await loadItems();
  await loadPaths();
}

onMounted(() => {
  if (ready.value) {
    // 登录态恢复不影响公开数据加载，但路径需要登录后再拉
    loadItems();
    if (isOwner.value) loadPaths();
  } else {
    loadItems();
  }
});

watch(isOwner, (owner) => {
  if (owner) loadPaths();
  else paths.value = {};
});

async function cycleStatus(item: DdlItem) {
  if (!isOwner.value) return;
  const target = nextStatus(item);
  try {
    const { error } = await getSupabase()
      .from('ddl_items')
      .update({ status: target })
      .eq('id', item.id);
    if (error) throw error;
    item.status = target;
    showToast(`已标记为「${STATUS_META[target].label}」`);
  } catch (error) {
    showToast(errorText(error));
  }
}

function openCreate() {
  editingId.value = null;
  form.value = {
    kind: 'homework',
    title: '',
    dueLocal: defaultDueLocal(),
    notes: '',
    folderPath: ''
  };
  formError.value = '';
  formOpen.value = true;
}

function openEdit(item: DdlItem) {
  editingId.value = item.id;
  form.value = {
    kind: item.kind,
    title: item.title,
    dueLocal: toLocalInput(item.due_at),
    notes: item.notes ?? '',
    folderPath: paths.value[item.id] ?? ''
  };
  formError.value = '';
  formOpen.value = true;
}

function closeForm() {
  if (saving.value) return;
  formOpen.value = false;
}

async function save() {
  formError.value = '';
  const title = form.value.title.trim();
  if (!title) {
    formError.value = '请填写标题';
    return;
  }
  if (!form.value.dueLocal) {
    formError.value = '请选择截止时间';
    return;
  }
  const due = new Date(form.value.dueLocal);
  if (Number.isNaN(due.getTime())) {
    formError.value = '截止时间格式不正确';
    return;
  }

  saving.value = true;
  const isEdit = Boolean(editingId.value);
  let targetId = editingId.value;
  let pathError = '';

  try {
    const supabase = getSupabase();
    const basePayload = {
      title,
      due_at: due.toISOString(),
      notes: form.value.notes
    };

    if (isEdit && targetId) {
      const original = items.value.find((item) => item.id === targetId);
      const nextKind = form.value.kind;
      // 作业有「未提交」，事件没有；切换为事件时自动回退到「未完成」
      const nextStatus: DdlStatus | null =
        original && original.kind === 'homework' && nextKind === 'event' && original.status === 'unsubmitted'
          ? 'todo'
          : null;
      const { error } = await supabase
        .from('ddl_items')
        .update({ ...basePayload, kind: nextKind, ...(nextStatus ? { status: nextStatus } : {}) })
        .eq('id', targetId);
      if (error) throw error;
    } else {
      const { data, error } = await supabase
        .from('ddl_items')
        .insert({
          ...basePayload,
          kind: form.value.kind,
          status: 'todo'
        })
        .select('id')
        .single();
      if (error) throw error;
      targetId = (data as { id: string }).id;
    }

    if (targetId) {
      const folder = form.value.folderPath.trim();
      if (form.value.kind === 'homework' && folder) {
        const { error } = await supabase
          .from('ddl_private')
          .upsert({ ddl_id: targetId, folder_path: folder });
        if (error) pathError = errorText(error);
      } else {
        const { error } = await supabase.from('ddl_private').delete().eq('ddl_id', targetId);
        if (error) pathError = errorText(error);
      }
    }

    formOpen.value = false;
    await refreshAll();
    showToast(pathError ? `已保存（路径保存失败：${pathError}）` : isEdit ? '已保存' : '已创建');
  } catch (error) {
    formError.value = errorText(error);
  } finally {
    saving.value = false;
  }
}

async function removeItem(item: DdlItem) {
  if (!window.confirm(`删除「${item.title}」？`)) return;
  try {
    const { error } = await getSupabase().from('ddl_items').delete().eq('id', item.id);
    if (error) throw error;
    showToast('已删除');
    await refreshAll();
  } catch (error) {
    showToast(errorText(error));
  }
}

async function copyPath(item: DdlItem) {
  const folder = paths.value[item.id];
  if (!folder) return;
  try {
    await navigator.clipboard.writeText(folder);
    showToast('已复制路径，粘贴到资源管理器地址栏即可打开');
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = folder;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      showToast('已复制路径');
    } catch {
      showToast('复制失败，请手动选择路径复制');
    }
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
        <div class="ws-filters">
          <button
            v-for="filter in KIND_FILTERS"
            :key="filter.value"
            class="ws-chip"
            :class="{ 'is-active': kindFilter === filter.value }"
            type="button"
            @click="kindFilter = filter.value"
          >
            {{ filter.label }}
          </button>
          <input v-model="search" class="ws-search" type="search" placeholder="搜索标题 / 备注" />
        </div>
        <div class="ws-toolbar-right">
          <span class="ws-summary">{{ activeCount }} 条进行中 / 共 {{ totalCount }} 条</span>
          <span v-if="!isOwner" class="ws-guest-hint">游客模式 · <a :href="loginHref">登录后可编辑</a></span>
          <button v-else class="btn btn--primary btn--sm" type="button" @click="openCreate">
            + 新建 DDL
          </button>
        </div>
      </div>

      <div v-if="loading" class="ws-loading">加载中…</div>
      <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>
      <div v-else-if="filteredItems.length === 0" class="ws-empty">
        <strong>{{ items.length === 0 ? '还没有 DDL' : '没有匹配的 DDL' }}</strong>
        {{
          items.length === 0
            ? isOwner
              ? '点击右上角「新建 DDL」添加第一条。'
              : '站主还没有添加 DDL，晚点再来看看。'
            : '换个关键词或筛选试试。'
        }}
      </div>

      <template v-else>
        <section
          v-for="group in visibleGroups"
          :key="group.key"
          class="ddl-group"
          :class="[group.toneClass, { 'is-collapsed': isCollapsed(group.key) }]"
        >
          <button class="ddl-group-head" type="button" @click="toggleGroup(group.key)">
            <span>{{ group.title }}</span>
            <span class="ddl-count">{{ group.items.length }}</span>
            <span class="ddl-chevron" aria-hidden="true">▾</span>
          </button>

          <div class="ddl-cards">
            <article
              v-for="item in group.items"
              :key="item.id"
              class="ddl-card"
              :class="['tone-' + dueInfo(item).tone, { 'is-done': item.status === 'done' }]"
            >
              <button
                v-if="isOwner"
                class="ddl-check"
                :class="{ 'is-unsubmitted': item.status === 'unsubmitted', 'is-done': item.status === 'done' }"
                type="button"
                :title="nextStatusHint(item)"
                :aria-label="nextStatusHint(item)"
                @click="cycleStatus(item)"
              >
                <svg v-if="item.status === 'done'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M4.5 12.5l5 5 10-11" />
                </svg>
                <svg v-else-if="item.status === 'unsubmitted'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                  <circle cx="12" cy="12" r="8" />
                  <path d="M12 7.5V12l3 2" />
                </svg>
              </button>

              <div class="ddl-body">
                <div class="ddl-top">
                  <span class="ddl-kind" :class="{ 'is-event': item.kind === 'event' }">{{ kindLabel(item) }}</span>
                  <h3 class="ddl-title">{{ item.title }}</h3>
                  <span class="ddl-status" :class="statusMeta(item).className">{{ statusMeta(item).label }}</span>
                  <span
                    v-if="item.status !== 'done'"
                    class="ddl-urgency"
                    :class="'is-' + dueInfo(item).tone"
                  >{{ dueInfo(item).label }}</span>
                </div>
                <p class="ddl-due">截止 {{ formatDateTime(item.due_at) }}</p>
                <p v-if="item.notes" class="ddl-notes"><LinkedText :text="item.notes" /></p>

                <template v-if="isOwner && item.kind === 'homework'">
                  <div v-if="paths[item.id]" class="ddl-path">
                    <span class="ddl-path__label">文件夹</span>
                    <code :title="paths[item.id]">{{ paths[item.id] }}</code>
                    <button class="btn btn--sm" type="button" @click="copyPath(item)">复制路径</button>
                  </div>
                  <p v-else class="ddl-path__empty">未设置文件夹路径</p>
                </template>
              </div>

              <div v-if="isOwner" class="ddl-actions">
                <button class="ddl-icon-btn" type="button" title="编辑" aria-label="编辑" @click="openEdit(item)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z" />
                  </svg>
                </button>
                <button class="ddl-icon-btn is-danger" type="button" title="删除" aria-label="删除" @click="removeItem(item)">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M10 11v6M14 11v6" />
                  </svg>
                </button>
              </div>
            </article>
          </div>
        </section>
      </template>
    </template>

    <div v-if="formOpen" class="ws-modal-backdrop" @click.self="closeForm">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ editingId ? '编辑 DDL' : '新建 DDL' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeForm">×</button>
        </div>
        <form @submit.prevent="save">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label>类型</label>
              <div class="ws-radio-row">
                <label class="ws-radio" :class="{ 'is-selected': form.kind === 'homework' }">
                  <input v-model="form.kind" type="radio" value="homework" /> 作业
                </label>
                <label class="ws-radio" :class="{ 'is-selected': form.kind === 'event' }">
                  <input v-model="form.kind" type="radio" value="event" /> 事件
                </label>
              </div>
              <p class="ws-hint">
                作业：未完成 / 未提交 / 已完成；事件：未完成 / 已完成。
                编辑时可以切换类型；作业切到事件时，「未提交」会自动变为「未完成」，作业文件夹路径会被清除。
              </p>
            </div>

            <div class="ws-field">
              <label for="ddl-title">标题 *</label>
              <input id="ddl-title" v-model="form.title" class="ws-input" maxlength="120" placeholder="例如：操作系统第三次实验报告" required />
            </div>

            <div class="ws-field">
              <label for="ddl-due">截止时间 *</label>
              <input id="ddl-due" v-model="form.dueLocal" class="ws-input" type="datetime-local" required />
            </div>

            <div class="ws-field">
              <label for="ddl-notes">备注</label>
              <textarea id="ddl-notes" v-model="form.notes" class="ws-textarea" rows="3" maxlength="5000" placeholder="补充说明（可选）"></textarea>
            </div>

            <div v-if="form.kind === 'homework'" class="ws-field">
              <label for="ddl-folder">文件夹路径（仅自己可见）</label>
              <input id="ddl-folder" v-model="form.folderPath" class="ws-input" placeholder="D:\courses\os\lab3" />
              <p class="ws-hint">保存后，在任务卡片上点「复制路径」，粘贴到资源管理器地址栏即可打开；游客看不到这个路径。</p>
            </div>

            <p v-if="formError" class="ws-error">{{ formError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeForm">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="saving">
              {{ saving ? '保存中…' : '保存' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="toast" class="ws-toast">{{ toast }}</div>
  </div>
</template>
