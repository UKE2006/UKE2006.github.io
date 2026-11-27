<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { withBase } from '../../utils/url';
import type { Course, CourseAdjustment, CourseSlot, DdlItem, Semester } from '../../lib/types';
import {
  PERIOD_START_TIMES,
  WEEKDAY_LABELS,
  addDays,
  blocksForDate,
  formatPeriodRange,
  pickDefaultSemester,
  type CourseBundle,
  type TimetableBlock
} from '../../lib/timetable';

const configured = isSupabaseConfigured;
const loading = ref(true);
const loadError = ref('');

const ddlItems = ref<DdlItem[]>([]);
const semesters = ref<Semester[]>([]);
const courses = ref<Course[]>([]);
const slots = ref<CourseSlot[]>([]);
const adjustments = ref<CourseAdjustment[]>([]);

const now = new Date();
const todayStart = startOfDay(now);
const todayKey = toDateKey(todayStart);

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dayDiff(date: Date, base: Date): number {
  return Math.round((startOfDay(date).getTime() - startOfDay(base).getTime()) / 86400000);
}

function formatDateTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** 近 3 天 DDL：今天 0 点起、接下来 72 小时内截止、未完成 */
const upcomingDdl = computed(() => {
  const start = todayStart.getTime();
  const end = addDays(todayStart, 3).getTime();
  return ddlItems.value
    .filter((item) => item.status !== 'done')
    .filter((item) => {
      const due = new Date(item.due_at).getTime();
      return Number.isFinite(due) && due >= start && due < end;
    })
    .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
});

const ddlShown = computed(() => upcomingDdl.value.slice(0, 6));

const semesterCourses = computed(() => {
  const semester = pickDefaultSemester(semesters.value, now);
  if (!semester) return [];
  return courses.value.filter((course) => course.semester_id === semester.id);
});

const currentSemester = computed(() => pickDefaultSemester(semesters.value, now));

const courseBundles = computed<CourseBundle[]>(() =>
  semesterCourses.value.map((course) => ({
    course,
    slots: slots.value.filter((slot) => slot.course_id === course.id)
  }))
);

interface CourseDayGroup {
  date: Date;
  key: string;
  label: string;
  blocks: TimetableBlock[];
}

const courseDays = computed<CourseDayGroup[]>(() => {
  const semester = currentSemester.value;
  if (!semester) return [];
  const groups: CourseDayGroup[] = [];
  for (let offset = 0; offset < 3; offset += 1) {
    const date = addDays(todayStart, offset);
    const blocks = blocksForDate(courseBundles.value, adjustments.value, semester, date);
    if (blocks.length === 0) continue;
    groups.push({
      date,
      key: toDateKey(date),
      label: dayLabel(date),
      blocks
    });
  }
  return groups;
});

function dayLabel(date: Date): string {
  const diff = dayDiff(date, now);
  const weekday = WEEKDAY_LABELS[(date.getDay() + 6) % 7];
  const prefix = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === 2 ? '后天' : '';
  return `${prefix} ${date.getMonth() + 1}/${date.getDate()} ${weekday}`;
}

function ddlDayLabel(date: Date): string {
  const diff = dayDiff(date, now);
  if (diff === 0) return '今天';
  if (diff === 1) return '明天';
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function ddlOverdue(item: DdlItem): boolean {
  return new Date(item.due_at).getTime() < now.getTime();
}

function ddlKindLabel(item: DdlItem): string {
  return item.kind === 'homework' ? '作业' : '事件';
}

function ddlStatusLabel(item: DdlItem): string {
  if (item.status === 'unsubmitted') return '未提交';
  if (item.status === 'done') return '已完成';
  return '未完成';
}

function courseLink(block: TimetableBlock): string {
  const semester = currentSemester.value;
  const semesterId = semester?.id ?? '';
  return `${withBase('/courses/')}?semester=${encodeURIComponent(semesterId)}&course=${encodeURIComponent(block.course.id)}`;
}

function courseKindLabel(block: TimetableBlock): string {
  if (block.kind === 'moved') return '调课';
  if (block.kind === 'makeup') return '补课';
  return '';
}

async function loadHomeData() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const supabase = getSupabase();
    const [ddlResult, semesterResult, courseResult, slotResult, adjustmentResult] = await Promise.all([
      supabase.from('ddl_items').select('id,kind,title,category,due_at,status,notes,created_at,updated_at').order('due_at', { ascending: true }),
      supabase.from('semesters').select('*').order('start_date', { ascending: true }),
      supabase.from('courses').select('*'),
      supabase.from('course_slots').select('*'),
      supabase.from('course_adjustments').select('*')
    ]);
    if (ddlResult.error) throw ddlResult.error;
    if (semesterResult.error) throw semesterResult.error;
    if (courseResult.error) throw courseResult.error;
    if (slotResult.error) throw slotResult.error;
    if (adjustmentResult.error) throw adjustmentResult.error;
    ddlItems.value = (ddlResult.data ?? []) as DdlItem[];
    semesters.value = (semesterResult.data ?? []) as Semester[];
    courses.value = (courseResult.data ?? []) as Course[];
    slots.value = (slotResult.data ?? []) as CourseSlot[];
    adjustments.value = (adjustmentResult.data ?? []) as CourseAdjustment[];
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error);
  } finally {
    loading.value = false;
  }
}

onMounted(loadHomeData);
</script>

<template>
  <div class="home-dashboard">
    <section class="home-panel">
      <div class="home-panel__head">
        <div>
          <p class="eyebrow">DDL</p>
          <h2>近 3 天 DDL</h2>
        </div>
        <a class="home-panel__link" :href="withBase('/ddl/')">打开 DDL →</a>
      </div>

      <p v-if="loading" class="home-panel__muted">加载中…</p>
      <p v-else-if="loadError" class="home-panel__muted">加载失败：{{ loadError }}</p>
      <p v-else-if="upcomingDdl.length === 0" class="home-panel__muted">近 3 天没有要交的 DDL。</p>
      <ul v-else class="home-ddl-list">
        <li v-for="item in ddlShown" :key="item.id" class="home-ddl-item" :class="{ 'is-overdue': ddlOverdue(item) }">
          <span class="home-ddl-time">
            {{ ddlDayLabel(new Date(item.due_at)) }}
            <small>{{ formatDateTime(new Date(item.due_at)) }}</small>
          </span>
          <div class="home-ddl-body">
            <p class="home-ddl-title">{{ item.title }}</p>
            <p class="home-ddl-meta">
              <span>{{ ddlKindLabel(item) }}</span>
              <span v-if="item.category">· {{ item.category }}</span>
              <span class="home-ddl-status">{{ ddlOverdue(item) ? '已逾期' : ddlStatusLabel(item) }}</span>
            </p>
          </div>
        </li>
      </ul>
      <p v-if="upcomingDdl.length > ddlShown.length" class="home-panel__more">
        共 {{ upcomingDdl.length }} 条，只显示前 {{ ddlShown.length }} 条
      </p>
    </section>

    <section class="home-panel">
      <div class="home-panel__head">
        <div>
          <p class="eyebrow">课程</p>
          <h2>近 3 天课程</h2>
        </div>
        <a class="home-panel__link" :href="withBase('/timetable/')">打开课程表 →</a>
      </div>

      <p v-if="loading" class="home-panel__muted">加载中…</p>
      <p v-else-if="loadError" class="home-panel__muted">加载失败：{{ loadError }}</p>
      <p v-else-if="courseDays.length === 0" class="home-panel__muted">
        {{ currentSemester ? '近 3 天没有课程。' : '课程表还没有数据。' }}
      </p>
      <div v-else class="home-course-days">
        <div v-for="group in courseDays" :key="group.key" class="home-course-day">
          <p class="home-course-day__label">{{ group.label }}</p>
          <a v-for="block in group.blocks" :key="block.key" class="home-course-item" :href="courseLink(block)">
            <span class="home-course-time">{{ PERIOD_START_TIMES[block.startPeriod] }} · {{ formatPeriodRange(block.startPeriod, block.endPeriod) }}</span>
            <span class="home-course-name">{{ block.course.name }}</span>
            <span class="home-course-room">{{ block.room || '未设置教室' }}</span>
            <span v-if="courseKindLabel(block)" class="home-course-kind">{{ courseKindLabel(block) }}</span>
          </a>
        </div>
      </div>
    </section>
  </div>
</template>
