<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import type { Goal, GoalMilestone } from '../../lib/types';

const configured = isSupabaseConfigured;
const { isOwner } = useAuth();

const loading = ref(true);
const loadError = ref('');
const goals = ref<Goal[]>([]);
const milestones = ref<GoalMilestone[]>([]);
const milestonesReady = ref(true);
const milestoneError = ref('');
const milestoneDrafts = ref<Record<string, string>>({});
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const modalOpen = ref(false);
const modalError = ref('');
const saving = ref(false);
const draft = ref({
  id: '' as string,
  title: '',
  description: '',
  targetDate: '',
  done: false
});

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

const sortedGoals = computed(() => {
  const list = [...goals.value];
  list.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.target_date && b.target_date) return a.target_date.localeCompare(b.target_date);
    if (a.target_date) return -1;
    if (b.target_date) return 1;
    return a.created_at.localeCompare(b.created_at);
  });
  return list;
});

const activeCount = computed(() => goals.value.filter((goal) => !goal.done).length);

const milestonesByGoal = computed(() => {
  const map: Record<string, GoalMilestone[]> = {};
  for (const milestone of milestones.value) {
    (map[milestone.goal_id] ??= []).push(milestone);
  }
  return map;
});

function milestonesFor(goalId: string): GoalMilestone[] {
  return milestonesByGoal.value[goalId] ?? [];
}

function milestoneDoneCount(goalId: string): number {
  return milestonesFor(goalId).filter((milestone) => milestone.done).length;
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code: unknown }).code) : '';
  const message = 'message' in error ? String((error as { message: unknown }).message) : '';
  return code === 'PGRST205' || /does not exist|schema cache/i.test(message);
}

function formatDate(value: string | null): string {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

function targetDateText(value: string | null): string {
  if (!value) return '';
  const target = new Date(`${value}T00:00:00`);
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((target.getTime() - start.getTime()) / 86400000);
  if (days === 0) return '就是今天';
  if (days > 0) return `还剩 ${days} 天`;
  return `已过 ${-days} 天`;
}

async function loadGoals() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const supabase = getSupabase();
    const [goalResult, milestoneResult] = await Promise.all([
      supabase.from('goals').select('*'),
      supabase
        .from('goal_milestones')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
    ]);
    if (goalResult.error) throw goalResult.error;
    goals.value = (goalResult.data ?? []) as Goal[];
    if (milestoneResult.error) {
      // 阶段目标表缺失/未授权不应拖垮整个长期目标页
      milestonesReady.value = false;
      milestoneError.value = String(
        (milestoneResult.error as { message?: unknown }).message ?? milestoneResult.error
      );
      milestones.value = [];
    } else {
      milestonesReady.value = true;
      milestoneError.value = '';
      milestones.value = (milestoneResult.data ?? []) as GoalMilestone[];
    }
  } catch (error) {
    if (isMissingTableError(error)) {
      milestonesReady.value = false;
      milestoneError.value = errorText(error);
    } else {
      loadError.value = errorText(error);
    }
  } finally {
    loading.value = false;
  }
}

onMounted(loadGoals);

function openCreate() {
  draft.value = { id: '', title: '', description: '', targetDate: '', done: false };
  modalError.value = '';
  modalOpen.value = true;
}

function openEdit(goal: Goal) {
  draft.value = {
    id: goal.id,
    title: goal.title,
    description: goal.description,
    targetDate: goal.target_date ?? '',
    done: goal.done
  };
  modalError.value = '';
  modalOpen.value = true;
}

function closeModal() {
  if (saving.value) return;
  modalOpen.value = false;
}

async function saveGoal() {
  modalError.value = '';
  const title = draft.value.title.trim();
  if (!title) {
    modalError.value = '请填写目标';
    return;
  }
  saving.value = true;
  try {
    const supabase = getSupabase();
    const payload = {
      title,
      description: draft.value.description,
      target_date: draft.value.targetDate || null,
      done: draft.value.done
    };
    if (draft.value.id) {
      const { error } = await supabase.from('goals').update(payload).eq('id', draft.value.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from('goals').insert({ ...payload, sort_order: 0 });
      if (error) throw error;
    }
    modalOpen.value = false;
    await loadGoals();
    showToast('目标已保存');
  } catch (error) {
    modalError.value = errorText(error);
  } finally {
    saving.value = false;
  }
}

async function toggleDone(goal: Goal) {
  if (!isOwner.value) return;
  try {
    const next = !goal.done;
    const { error } = await getSupabase().from('goals').update({ done: next }).eq('id', goal.id);
    if (error) throw error;
    goal.done = next;
    showToast(next ? '已标记完成' : '已恢复为未完成');
  } catch (error) {
    showToast(errorText(error));
  }
}

async function deleteGoal(goal: Goal) {
  if (!window.confirm(`删除目标「${goal.title}」？`)) return;
  try {
    const { error } = await getSupabase().from('goals').delete().eq('id', goal.id);
    if (error) throw error;
    await loadGoals();
    showToast('目标已删除');
  } catch (error) {
    showToast(errorText(error));
  }
}

/* ------------------------------------------------------------------ */
/* 阶段性目标                                                          */
/* ------------------------------------------------------------------ */

async function addMilestone(goal: Goal) {
  if (!isOwner.value || !milestonesReady.value) return;
  const title = String(milestoneDrafts.value[goal.id] ?? '').trim();
  if (!title) return;
  const current = milestonesFor(goal.id);
  const sortOrder = current.length > 0 ? Math.max(...current.map((item) => item.sort_order)) + 1 : 0;
  try {
    const { error } = await getSupabase().from('goal_milestones').insert({
      goal_id: goal.id,
      title,
      done: false,
      sort_order: sortOrder
    });
    if (error) throw error;
    milestoneDrafts.value[goal.id] = '';
    await loadGoals();
    showToast('阶段目标已添加');
  } catch (error) {
    showToast(errorText(error));
  }
}

async function toggleMilestone(milestone: GoalMilestone) {
  if (!isOwner.value || !milestonesReady.value) return;
  const next = !milestone.done;
  try {
    const { error } = await getSupabase()
      .from('goal_milestones')
      .update({ done: next })
      .eq('id', milestone.id);
    if (error) throw error;
    milestone.done = next;
  } catch (error) {
    showToast(errorText(error));
  }
}

async function deleteMilestone(milestone: GoalMilestone) {
  if (!milestonesReady.value) return;
  if (!window.confirm(`删除阶段目标「${milestone.title}」？`)) return;
  try {
    const { error } = await getSupabase().from('goal_milestones').delete().eq('id', milestone.id);
    if (error) throw error;
    await loadGoals();
    showToast('阶段目标已删除');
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
        <p class="ws-summary">{{ activeCount }} 个进行中 / 共 {{ goals.length }} 个目标</p>
        <div class="ws-toolbar-right">
          <span v-if="!isOwner" class="ws-guest-hint">游客模式 · 登录后可编辑</span>
          <button v-else class="btn btn--primary btn--sm" type="button" @click="openCreate">+ 新建目标</button>
        </div>
      </div>

      <div v-if="loading" class="ws-loading">加载中…</div>
      <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>
      <div v-else-if="goals.length === 0" class="ws-empty">
        <strong>还没有长期目标</strong>
        {{ isOwner ? '点击右上角「新建目标」添加一个，比如“考研上岸”。' : '站主还没有添加长期目标。' }}
      </div>

      <div v-if="isOwner && !milestonesReady && !loading" class="ws-notice">
        阶段性目标暂不可用：{{ milestoneError || '数据表未初始化' }}。
        请在 Supabase SQL Editor 重新执行
        <code>supabase/migrations/20261128_goal_milestones.sql</code>
        （包含建表与 GRANT 授权），然后刷新页面。长期目标本身仍可正常使用。
      </div>

      <div v-if="!loading && !loadError && goals.length > 0" class="goal-grid">
        <article
          v-for="goal in sortedGoals"
          :key="goal.id"
          class="goal-card"
          :class="{ 'is-done': goal.done }"
        >
          <div class="goal-card__top">
            <button
              v-if="isOwner"
              class="goal-check"
              :class="{ 'is-done': goal.done }"
              type="button"
              :title="goal.done ? '标记为未完成' : '标记为完成'"
              :aria-label="goal.done ? '标记为未完成' : '标记为完成'"
              @click="toggleDone(goal)"
            >
              <svg v-if="goal.done" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                <path d="M4.5 12.5l5 5 10-11" />
              </svg>
            </button>
            <h3 class="goal-title">{{ goal.title }}</h3>
            <span v-if="goal.done" class="goal-state is-done">已完成</span>
            <span v-else class="goal-state">进行中</span>
          </div>

          <p v-if="goal.target_date" class="goal-date">
            {{ formatDate(goal.target_date) }} · {{ targetDateText(goal.target_date) }}
          </p>
          <p v-if="goal.description" class="goal-desc">{{ goal.description }}</p>

          <div
            v-if="milestonesReady && (isOwner || milestonesFor(goal.id).length > 0)"
            class="goal-milestones"
          >
            <div class="goal-milestones__head">
              <span>阶段性目标</span>
              <span v-if="milestonesFor(goal.id).length > 0" class="goal-milestones__count">
                {{ milestoneDoneCount(goal.id) }}/{{ milestonesFor(goal.id).length }} 完成
              </span>
            </div>

            <ul v-if="milestonesFor(goal.id).length > 0" class="goal-milestones__list">
              <li
                v-for="milestone in milestonesFor(goal.id)"
                :key="milestone.id"
                class="goal-milestone"
                :class="{ 'is-done': milestone.done }"
              >
                <button
                  v-if="isOwner"
                  class="goal-milestone__check"
                  :class="{ 'is-done': milestone.done }"
                  type="button"
                  :title="milestone.done ? '标记为未完成' : '标记为完成'"
                  :aria-label="milestone.done ? '标记为未完成' : '标记为完成'"
                  @click="toggleMilestone(milestone)"
                >
                  <svg v-if="milestone.done" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4.5 12.5l5 5 10-11" />
                  </svg>
                </button>
                <span v-else class="goal-milestone__mark" :class="{ 'is-done': milestone.done }">
                  {{ milestone.done ? '✓' : '○' }}
                </span>
                <span class="goal-milestone__title">{{ milestone.title }}</span>
                <button
                  v-if="isOwner"
                  class="goal-milestone__remove"
                  type="button"
                  title="删除阶段目标"
                  aria-label="删除阶段目标"
                  @click="deleteMilestone(milestone)"
                >×</button>
              </li>
            </ul>
            <p v-else class="goal-milestones__empty">还没有阶段性目标。</p>

            <form v-if="isOwner" class="goal-milestones__add" @submit.prevent="addMilestone(goal)">
              <input
                v-model="milestoneDrafts[goal.id]"
                class="ws-input"
                maxlength="120"
                placeholder="添加阶段性目标，例如“数学一轮复习”"
                aria-label="阶段性目标标题"
              />
              <button class="btn btn--sm" type="submit" :disabled="!String(milestoneDrafts[goal.id] ?? '').trim()">添加</button>
            </form>
          </div>

          <div v-if="isOwner" class="goal-actions">
            <button class="btn btn--sm" type="button" @click="openEdit(goal)">编辑</button>
            <button class="btn btn--sm ws-danger-text" type="button" @click="deleteGoal(goal)">删除</button>
          </div>
        </article>
      </div>
    </template>

    <div v-if="modalOpen" class="ws-modal-backdrop" @click.self="closeModal">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ draft.id ? '编辑目标' : '新建长期目标' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeModal">×</button>
        </div>
        <form @submit.prevent="saveGoal">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label for="goal-title">目标 *</label>
              <input id="goal-title" v-model="draft.title" class="ws-input" maxlength="120" required placeholder="例如：考研上岸" />
            </div>
            <div class="ws-field">
              <label for="goal-desc">描述（可选）</label>
              <textarea id="goal-desc" v-model="draft.description" class="ws-textarea" rows="3" maxlength="5000" placeholder="为什么定这个目标、目前的情况…"></textarea>
            </div>
            <div class="ws-field-row">
              <div class="ws-field">
                <label for="goal-date">目标日期（可选）</label>
                <input id="goal-date" v-model="draft.targetDate" class="ws-input" type="date" />
              </div>
              <div class="ws-field">
                <label>状态</label>
                <label class="ws-radio" :class="{ 'is-selected': draft.done }">
                  <input v-model="draft.done" type="checkbox" /> 已完成
                </label>
              </div>
            </div>
            <p v-if="modalError" class="ws-error">{{ modalError }}</p>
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
