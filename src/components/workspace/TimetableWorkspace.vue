<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import { withBase } from '../../utils/url';
import type { Course, CourseAdjustment, CourseSlot, Semester } from '../../lib/types';
import {
  PERIODS,
  PERIOD_START_TIMES,
  WEEKDAY_LABELS,
  addDays,
  adjustmentDescription,
  adjustmentLabel,
  blocksForDate,
  blocksForWeek,
  formatPeriodRange,
  formatWeekRange,
  layoutDayBlocks,
  parseDateOnly,
  pickDefaultSemester,
  semesterTotalWeeks,
  semesterWeekForDate,
  toDateOnly,
  weekDates,
  type PositionedBlock,
  type TimetableBlock
} from '../../lib/timetable';

const configured = isSupabaseConfigured;
const { isOwner } = useAuth();

const loading = ref(true);
const loadError = ref('');
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const semesters = ref<Semester[]>([]);
const courses = ref<Course[]>([]);
const slots = ref<CourseSlot[]>([]);
const adjustments = ref<CourseAdjustment[]>([]);
const selectedSemesterId = ref('');
const selectedWeek = ref(1);

const blockModalOpen = ref(false);
const selectedBlock = ref<TimetableBlock | null>(null);

const adjustmentModalOpen = ref(false);
const adjustmentMode = ref<'makeup' | 'move'>('makeup');
const adjustmentError = ref('');
const savingAdjustment = ref(false);
const adjustmentForm = ref({
  courseId: '',
  targetDate: '',
  startPeriod: 1,
  endPeriod: 2,
  room: '',
  note: '',
  sourceDate: '',
  sourceStart: 1,
  sourceEnd: 1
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

/* ------------------------------------------------------------------ */
/* 数据加载                                                            */
/* ------------------------------------------------------------------ */

const selectedSemester = computed(
  () => semesters.value.find((semester) => semester.id === selectedSemesterId.value) ?? null
);

const semesterCourses = computed(() =>
  courses.value.filter((course) => course.semester_id === selectedSemesterId.value)
);

const bundles = computed(() =>
  semesterCourses.value.map((course) => ({
    course,
    slots: slots.value.filter((slot) => slot.course_id === course.id)
  }))
);

const semesterAdjustments = computed(() =>
  adjustments.value.filter((adjustment) => adjustment.semester_id === selectedSemesterId.value)
);

const weekCount = computed(() =>
  selectedSemester.value ? semesterTotalWeeks(selectedSemester.value) : 0
);

const currentWeek = computed(() =>
  selectedSemester.value ? semesterWeekForDate(selectedSemester.value, new Date()) : 0
);

const weekDateList = computed(() =>
  selectedSemester.value ? weekDates(selectedSemester.value, selectedWeek.value) : []
);

const blocksByWeekday = computed<PositionedBlock[][]>(() => {
  const empty = Array.from({ length: 7 }, () => [] as PositionedBlock[]);
  if (!selectedSemester.value) return empty;
  const blocks = blocksForWeek(
    bundles.value,
    semesterAdjustments.value,
    selectedSemester.value,
    selectedWeek.value
  );
  const byDay: TimetableBlock[][] = Array.from({ length: 7 }, () => []);
  for (const block of blocks) byDay[block.weekday - 1].push(block);
  return byDay.map((day) => layoutDayBlocks(day));
});

const allBlocks = computed(() => blocksByWeekday.value.flat());

const todayBlocks = computed(() => {
  if (!selectedSemester.value) return [];
  return blocksForDate(bundles.value, semesterAdjustments.value, selectedSemester.value, new Date());
});

const tomorrowBlocks = computed(() => {
  if (!selectedSemester.value) return [];
  return blocksForDate(
    bundles.value,
    semesterAdjustments.value,
    selectedSemester.value,
    addDays(new Date(), 1)
  );
});

const todayLabel = computed(() => formatDayLabel(new Date(), '今天'));
const tomorrowLabel = computed(() => formatDayLabel(addDays(new Date(), 1), '明天'));
const todayInSemester = computed(
  () => Boolean(selectedSemester.value && semesterWeekForDate(selectedSemester.value, new Date()))
);
const tomorrowInSemester = computed(
  () =>
    Boolean(
      selectedSemester.value && semesterWeekForDate(selectedSemester.value, addDays(new Date(), 1))
    )
);

const gridStyle = {
  gridTemplateColumns: '64px repeat(7, minmax(0, 1fr))',
  gridTemplateRows: '46px repeat(13, 54px)'
};

function formatDayLabel(date: Date, prefix: string): string {
  return `${prefix} ${date.getMonth() + 1}月${date.getDate()}日 周${'一二三四五六日'[(date.getDay() + 6) % 7]}`;
}

function isToday(date: Date): boolean {
  return toDateOnly(date) === toDateOnly(new Date());
}

function isTodayColumn(block: TimetableBlock): boolean {
  return block.date === toDateOnly(new Date());
}

function courseColorClass(courseId: string): string {
  let hash = 0;
  for (let index = 0; index < courseId.length; index += 1) {
    hash = (hash * 31 + courseId.charCodeAt(index)) >>> 0;
  }
  return `tt-color-${hash % 6}`;
}

function kindClass(kind: TimetableBlock['kind']): string {
  return kind === 'class' ? '' : kind === 'moved' ? 'is-moved' : 'is-makeup';
}

function blockStyle(block: PositionedBlock) {
  const width = 100 / block.lanes;
  return {
    gridColumn: String(block.weekday + 1),
    gridRow: `${block.startPeriod + 1} / ${block.endPeriod + 2}`,
    width: `calc(${width}% - 6px)`,
    marginLeft: `calc(${width * block.lane}% + 3px)`,
    justifySelf: 'start',
    zIndex: 2 + block.lane
  } as Record<string, string | number>;
}

async function loadAll() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const supabase = getSupabase();
    const [semesterResult, courseResult, slotResult, adjustmentResult] = await Promise.all([
      supabase.from('semesters').select('*').order('start_date', { ascending: true }),
      supabase.from('courses').select('*'),
      supabase.from('course_slots').select('*'),
      supabase.from('course_adjustments').select('*').order('created_at', { ascending: false })
    ]);
    if (semesterResult.error) throw semesterResult.error;
    if (courseResult.error) throw courseResult.error;
    if (slotResult.error) throw slotResult.error;
    if (adjustmentResult.error) throw adjustmentResult.error;
    semesters.value = (semesterResult.data ?? []) as Semester[];
    courses.value = (courseResult.data ?? []) as Course[];
    slots.value = (slotResult.data ?? []) as CourseSlot[];
    adjustments.value = (adjustmentResult.data ?? []) as CourseAdjustment[];
    applyDefaults();
  } catch (error) {
    loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}

async function loadAdjustments() {
  try {
    const { data, error } = await getSupabase()
      .from('course_adjustments')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error) adjustments.value = (data ?? []) as CourseAdjustment[];
  } catch {
    /* ignore */
  }
}

function applyDefaults() {
  const params = new URLSearchParams(window.location.search);
  const querySemester = params.get('semester');
  const defaults = pickDefaultSemester(semesters.value);
  selectedSemesterId.value =
    querySemester && semesters.value.some((semester) => semester.id === querySemester)
      ? querySemester
      : (defaults?.id ?? '');
  selectedWeek.value = currentWeek.value || 1;
}

onMounted(loadAll);

watch(selectedSemesterId, () => {
  selectedWeek.value = currentWeek.value || 1;
});

/* ------------------------------------------------------------------ */
/* 导航                                                                */
/* ------------------------------------------------------------------ */

function changeWeek(delta: number) {
  const next = Math.min(weekCount.value, Math.max(1, selectedWeek.value + delta));
  selectedWeek.value = next;
}

function goCurrentWeek() {
  if (currentWeek.value) selectedWeek.value = currentWeek.value;
}

function openCoursePage(courseId: string) {
  const semesterId = selectedSemester.value?.id ?? '';
  window.location.assign(
    withBase(`/courses/?semester=${encodeURIComponent(semesterId)}&course=${encodeURIComponent(courseId)}`)
  );
}

/* ------------------------------------------------------------------ */
/* 点击课程块                                                          */
/* ------------------------------------------------------------------ */

function handleBlockClick(block: TimetableBlock) {
  if (!isOwner.value) {
    openCoursePage(block.course.id);
    return;
  }
  selectedBlock.value = block;
  blockModalOpen.value = true;
}

function closeBlockModal() {
  blockModalOpen.value = false;
  selectedBlock.value = null;
}

function blockOpenCourse() {
  if (!selectedBlock.value) return;
  openCoursePage(selectedBlock.value.course.id);
}

/* ------------------------------------------------------------------ */
/* 调课 / 补课 / 停课                                                  */
/* ------------------------------------------------------------------ */

function openMakeup() {
  const semester = selectedSemester.value;
  if (!semester) {
    showToast('请先选择学期');
    return;
  }
  if (semesterCourses.value.length === 0) {
    showToast('这个学期还没有课程，请先去课程页添加');
    return;
  }
  const now = new Date();
  const target = semesterWeekForDate(semester, now)
    ? now
    : weekDates(semester, selectedWeek.value)[0];
  adjustmentMode.value = 'makeup';
  adjustmentForm.value = {
    courseId: semesterCourses.value[0].id,
    targetDate: toDateOnly(target),
    startPeriod: 1,
    endPeriod: 2,
    room: '',
    note: '',
    sourceDate: '',
    sourceStart: 1,
    sourceEnd: 1
  };
  adjustmentError.value = '';
  adjustmentModalOpen.value = true;
}

function openMoveFromBlock() {
  const block = selectedBlock.value;
  if (!block) return;
  adjustmentMode.value = 'move';
  adjustmentForm.value = {
    courseId: block.course.id,
    targetDate: block.date,
    startPeriod: block.startPeriod,
    endPeriod: block.endPeriod,
    room: block.room,
    note: '',
    sourceDate: block.date,
    sourceStart: block.startPeriod,
    sourceEnd: block.endPeriod
  };
  adjustmentError.value = '';
  blockModalOpen.value = false;
  adjustmentModalOpen.value = true;
}

async function submitCancel() {
  const block = selectedBlock.value;
  if (!block) return;
  if (!window.confirm(`把 ${block.course.name}（${block.date} 第 ${block.startPeriod}-${block.endPeriod} 节）设为停课？`)) return;
  try {
    const { error } = await getSupabase().from('course_adjustments').insert({
      semester_id: selectedSemester.value?.id,
      course_id: block.course.id,
      kind: 'cancel',
      source_date: block.date,
      source_start_period: block.startPeriod,
      source_end_period: block.endPeriod,
      room: '',
      note: ''
    });
    if (error) throw error;
    closeBlockModal();
    await loadAdjustments();
    showToast('已停课');
  } catch (error) {
    showToast(errorText(error));
  }
}

async function saveAdjustment() {
  adjustmentError.value = '';
  const form = adjustmentForm.value;
  const semester = selectedSemester.value;
  if (!semester) return;
  if (!form.courseId) {
    adjustmentError.value = '请选择课程';
    return;
  }
  if (!form.targetDate) {
    adjustmentError.value = '请选择目标日期';
    return;
  }
  const target = parseDateOnly(form.targetDate);
  if (form.targetDate < semester.start_date || form.targetDate > semester.end_date) {
    adjustmentError.value = '目标日期必须在学期范围内';
    return;
  }
  if (form.startPeriod > form.endPeriod) {
    adjustmentError.value = '开始节次不能晚于结束节次';
    return;
  }
  if (adjustmentMode.value === 'move' && !form.sourceDate) {
    adjustmentError.value = '缺少原课程日期';
    return;
  }
  savingAdjustment.value = true;
  try {
    const { error } = await getSupabase()
      .from('course_adjustments')
      .insert({
        semester_id: semester.id,
        course_id: form.courseId,
        kind: adjustmentMode.value,
        source_date: adjustmentMode.value === 'move' ? form.sourceDate : null,
        source_start_period: adjustmentMode.value === 'move' ? form.sourceStart : null,
        source_end_period: adjustmentMode.value === 'move' ? form.sourceEnd : null,
        target_date: form.targetDate,
        target_start_period: form.startPeriod,
        target_end_period: form.endPeriod,
        room: form.room.trim(),
        note: form.note
      });
    if (error) throw error;
    adjustmentModalOpen.value = false;
    await loadAdjustments();
    showToast(adjustmentMode.value === 'move' ? '已调课' : '已补课');
  } catch (error) {
    adjustmentError.value = errorText(error);
  } finally {
    savingAdjustment.value = false;
  }
}

async function deleteAdjustment(id: string) {
  if (!window.confirm('删除这条调课/补课/停课记录？')) return;
  try {
    const { error } = await getSupabase().from('course_adjustments').delete().eq('id', id);
    if (error) throw error;
    if (selectedBlock.value?.adjustmentId === id) closeBlockModal();
    await loadAdjustments();
    showToast('已删除调整记录');
  } catch (error) {
    showToast(errorText(error));
  }
}

function closeAdjustmentModal() {
  if (savingAdjustment.value) return;
  adjustmentModalOpen.value = false;
}

function adjustmentBundle(adjustment: CourseAdjustment) {
  return bundles.value.find((bundle) => bundle.course.id === adjustment.course_id);
}
</script>

<template>
  <div class="wrap ws-page">
    <div v-if="!configured" class="ws-notice">
      尚未配置 Supabase。请在项目根目录的 <code>.env.local</code> 里填写
      <code>PUBLIC_SUPABASE_URL</code> 和 <code>PUBLIC_SUPABASE_ANON_KEY</code>，然后重启开发服务器。
    </div>

    <template v-else>
      <div class="tt-toolbar">
        <div class="sem-picker">
          <label for="tt-semester">学期</label>
          <select id="tt-semester" v-model="selectedSemesterId" class="ws-select sem-select">
            <option v-if="semesters.length === 0" value="">暂无学期</option>
            <option v-for="semester in semesters" :key="semester.id" :value="semester.id">
              {{ semester.name }}（{{ semester.start_date }} ~ {{ semester.end_date }}）
            </option>
          </select>
        </div>

        <div v-if="selectedSemester" class="tt-week-controls">
          <button class="btn btn--sm" type="button" :disabled="selectedWeek <= 1" @click="changeWeek(-1)">‹ 上一周</button>
          <span class="tt-week-label">
            第 {{ selectedWeek }} / {{ weekCount }} 周
            <span class="tt-week-range">{{ formatWeekRange(selectedSemester, selectedWeek) }}</span>
          </span>
          <button class="btn btn--sm" type="button" :disabled="selectedWeek >= weekCount" @click="changeWeek(1)">下一周 ›</button>
          <button
            v-if="currentWeek && selectedWeek !== currentWeek"
            class="btn btn--sm"
            type="button"
            @click="goCurrentWeek"
          >回到本周</button>
          <button v-if="isOwner" class="btn btn--primary btn--sm" type="button" @click="openMakeup">+ 补课</button>
        </div>
      </div>

      <div v-if="loading" class="ws-loading">加载中…</div>
      <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>
      <div v-else-if="semesters.length === 0" class="ws-empty">
        <strong>还没有学期</strong>
        {{ isOwner ? '请先去「课程」页新建学期和课程。' : '站主还没有添加学期和课程。' }}
      </div>
      <div v-else-if="semesterCourses.length === 0" class="ws-empty">
        <strong>这个学期还没有课程</strong>
        {{ isOwner ? '请先去「课程」页添加课程和上课时段。' : '站主还没有添加课程。' }}
      </div>

      <template v-else>
        <div class="tt-scroll">
          <div class="tt-grid" :style="gridStyle">
            <div class="tt-corner" :style="{ gridColumn: '1', gridRow: '1' }">节次</div>
            <div
              v-for="(date, index) in weekDateList"
              :key="'day-' + index"
              class="tt-dayhead"
              :class="{ 'is-today': isToday(date) }"
              :style="{ gridColumn: String(index + 2), gridRow: '1' }"
            >
              <span class="tt-dayname">{{ WEEKDAY_LABELS[index] }}</span>
              <span class="tt-daydate">{{ date.getMonth() + 1 }}/{{ date.getDate() }}</span>
            </div>

            <div
              v-for="period in PERIODS"
              :key="'time-' + period"
              class="tt-time"
              :style="{ gridColumn: '1', gridRow: String(period + 1) }"
            >
              <span class="tt-period">{{ period }}</span>
              <span class="tt-start">{{ PERIOD_START_TIMES[period] }}</span>
            </div>

            <div
              v-for="block in allBlocks"
              :key="block.key"
              class="tt-block"
              :class="[courseColorClass(block.course.id), kindClass(block.kind), { 'is-today': isTodayColumn(block) }]"
              :style="blockStyle(block)"
              @click="handleBlockClick(block)"
            >
              <span class="tt-block__name">{{ block.course.name }}</span>
              <span class="tt-block__meta">{{ block.room || '教室未设置' }}</span>
              <span v-if="block.kind !== 'class'" class="tt-block__flag">
                {{ block.kind === 'moved' ? '调课' : '补课' }}
              </span>
            </div>
          </div>
        </div>

        <div class="tt-today-panel">
          <section class="tt-today-card">
            <header class="tt-today-head">
              <h3>{{ todayLabel }}</h3>
              <span v-if="!todayInSemester" class="ws-muted">不在该学期内</span>
            </header>
            <ul v-if="todayBlocks.length > 0" class="tt-today-list">
              <li v-for="block in todayBlocks" :key="'today-' + block.key" class="tt-today-item" @click="handleBlockClick(block)">
                <span class="tt-today-time">{{ formatPeriodRange(block.startPeriod, block.endPeriod) }} · {{ PERIOD_START_TIMES[block.startPeriod] }}</span>
                <span class="tt-today-name">{{ block.course.name }}</span>
                <span class="tt-today-room">{{ block.room || '教室未设置' }}</span>
              </li>
            </ul>
            <p v-else class="ws-muted">今天没课。</p>
          </section>

          <section class="tt-today-card">
            <header class="tt-today-head">
              <h3>{{ tomorrowLabel }}</h3>
              <span v-if="!tomorrowInSemester" class="ws-muted">不在该学期内</span>
            </header>
            <ul v-if="tomorrowBlocks.length > 0" class="tt-today-list">
              <li v-for="block in tomorrowBlocks" :key="'tomorrow-' + block.key" class="tt-today-item" @click="handleBlockClick(block)">
                <span class="tt-today-time">{{ formatPeriodRange(block.startPeriod, block.endPeriod) }} · {{ PERIOD_START_TIMES[block.startPeriod] }}</span>
                <span class="tt-today-name">{{ block.course.name }}</span>
                <span class="tt-today-room">{{ block.room || '教室未设置' }}</span>
              </li>
            </ul>
            <p v-else class="ws-muted">明天没课。</p>
          </section>
        </div>

        <section v-if="isOwner && semesterAdjustments.length > 0" class="tt-adjustments">
          <h3>调课 / 补课 / 停课记录</h3>
          <ul>
            <li v-for="adjustment in semesterAdjustments" :key="adjustment.id" class="tt-adj-item">
              <span class="tt-adj-kind" :class="'kind-' + adjustment.kind">{{ adjustmentLabel(adjustment.kind) }}</span>
              <span class="tt-adj-text">{{ adjustmentDescription(adjustment, adjustmentBundle(adjustment)) }}</span>
              <button class="btn btn--sm ws-danger-text" type="button" @click="deleteAdjustment(adjustment.id)">删除</button>
            </li>
          </ul>
        </section>
      </template>
    </template>

    <!-- 课程块操作弹窗 -->
    <div v-if="blockModalOpen && selectedBlock" class="ws-modal-backdrop" @click.self="closeBlockModal">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ selectedBlock.course.name }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeBlockModal">×</button>
        </div>
        <div class="ws-modal-body">
          <p class="ws-muted">
            {{ selectedBlock.date }} · {{ formatPeriodRange(selectedBlock.startPeriod, selectedBlock.endPeriod) }}
            · {{ selectedBlock.room || '教室未设置' }}
            <span v-if="selectedBlock.kind !== 'class'" class="tt-block__flag">
              {{ selectedBlock.kind === 'moved' ? '调课' : '补课' }}
            </span>
          </p>
          <div class="tt-modal-actions">
            <button class="btn" type="button" @click="blockOpenCourse">查看课程</button>
            <template v-if="selectedBlock.kind === 'class'">
              <button class="btn" type="button" @click="openMoveFromBlock">调课</button>
              <button class="btn ws-danger-text" type="button" @click="submitCancel">停课</button>
            </template>
            <button
              v-if="selectedBlock.adjustmentId"
              class="btn ws-danger-text"
              type="button"
              @click="selectedBlock.adjustmentId && deleteAdjustment(selectedBlock.adjustmentId)"
            >删除这条调整</button>
          </div>
        </div>
        <div class="ws-modal-foot">
          <button class="btn" type="button" @click="closeBlockModal">关闭</button>
        </div>
      </div>
    </div>

    <!-- 调课 / 补课弹窗 -->
    <div v-if="adjustmentModalOpen" class="ws-modal-backdrop" @click.self="closeAdjustmentModal">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ adjustmentMode === 'move' ? '调课' : '补课' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeAdjustmentModal">×</button>
        </div>
        <form @submit.prevent="saveAdjustment">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label for="adj-course">课程 *</label>
              <select id="adj-course" v-model="adjustmentForm.courseId" class="ws-select" required>
                <option v-for="bundle in bundles" :key="bundle.course.id" :value="bundle.course.id">{{ bundle.course.name }}</option>
              </select>
            </div>

            <p v-if="adjustmentMode === 'move'" class="ws-hint">
              原课程：{{ adjustmentForm.sourceDate }} · {{ formatPeriodRange(adjustmentForm.sourceStart, adjustmentForm.sourceEnd) }}
            </p>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="adj-date">{{ adjustmentMode === 'move' ? '调到哪一天' : '补课日期' }}</label>
                <input
                  id="adj-date"
                  v-model="adjustmentForm.targetDate"
                  class="ws-input"
                  type="date"
                  :min="selectedSemester?.start_date"
                  :max="selectedSemester?.end_date"
                  required
                />
              </div>
              <div class="ws-field">
                <label>节次</label>
                <div class="tt-period-row">
                  <select v-model.number="adjustmentForm.startPeriod" class="ws-select" aria-label="开始节次">
                    <option v-for="period in PERIODS" :key="period" :value="period">第 {{ period }} 节</option>
                  </select>
                  <span>-</span>
                  <select v-model.number="adjustmentForm.endPeriod" class="ws-select" aria-label="结束节次">
                    <option v-for="period in PERIODS" :key="period" :value="period">第 {{ period }} 节</option>
                  </select>
                </div>
              </div>
            </div>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="adj-room">教室（可选）</label>
                <input id="adj-room" v-model="adjustmentForm.room" class="ws-input" maxlength="60" placeholder="留空则用该课程默认教室" />
              </div>
              <div class="ws-field">
                <label for="adj-note">备注（可选）</label>
                <input id="adj-note" v-model="adjustmentForm.note" class="ws-input" maxlength="120" />
              </div>
            </div>

            <p v-if="adjustmentError" class="ws-error">{{ adjustmentError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeAdjustmentModal">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="savingAdjustment">
              {{ savingAdjustment ? '保存中…' : '保存' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="toast" class="ws-toast">{{ toast }}</div>
  </div>
</template>
