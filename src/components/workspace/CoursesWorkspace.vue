<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import { withBase } from '../../utils/url';
import LinkedText from '../LinkedText.vue';
import type { Course, CourseSlot, CourseType, Semester } from '../../lib/types';
import {
  PERIODS,
  WEEKDAY_LABELS,
  addDays,
  defaultRoom,
  parseDateOnly,
  pickDefaultSemester,
  semesterTotalWeeks,
  slotDescription,
  startOfWeek,
  toDateOnly
} from '../../lib/timetable';

interface SlotDraft {
  weekday: number;
  start_period: number;
  end_period: number;
  week_type: 'all' | 'odd' | 'even';
  week_from: number;
  week_to: number;
  room: string;
}

interface CourseDraft {
  id: string | null;
  name: string;
  classroom: string;
  credits: string;
  course_type: CourseType;
  description: string;
  slots: SlotDraft[];
  htmlPath: string | null;
  htmlName: string | null;
  materialsPath: string;
}

const COURSE_TYPE_LABELS: Record<CourseType, string> = {
  required: '必修课',
  limited_elective: '限选课',
  elective: '选修课'
};

const configured = isSupabaseConfigured;
const { isOwner } = useAuth();

const loading = ref(true);
const loadError = ref('');
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const semesters = ref<Semester[]>([]);
const courses = ref<Course[]>([]);
const slots = ref<CourseSlot[]>([]);
const paths = ref<Record<string, string>>({});
const selectedSemesterId = ref('');
const highlightCourseId = ref('');

const semesterModalOpen = ref(false);
const semesterForm = ref({ id: '', name: '', start: '', end: '' });
const semesterError = ref('');
const savingSemester = ref(false);

const courseModalOpen = ref(false);
const courseError = ref('');
const savingCourse = ref(false);
const uploadingHtml = ref(false);
const htmlDragging = ref(false);
const originalHtmlPath = ref<string | null>(null);
const courseDraft = ref<CourseDraft>(emptyCourseDraft());

function emptyCourseDraft(): CourseDraft {
  return {
    id: null,
    name: '',
    classroom: '',
    credits: '',
    course_type: 'required',
    description: '',
    slots: [defaultSlotDraft()],
    htmlPath: null,
    htmlName: null,
    materialsPath: ''
  };
}

function defaultSlotDraft(): SlotDraft {
  return {
    weekday: 1,
    start_period: 1,
    end_period: 2,
    week_type: 'all',
    week_from: 1,
    week_to: 16,
    room: ''
  };
}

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

const selectedSemester = computed(
  () => semesters.value.find((semester) => semester.id === selectedSemesterId.value) ?? null
);

const semesterCourses = computed(() =>
  courses.value.filter((course) => course.semester_id === selectedSemesterId.value)
);

const slotsByCourse = computed(() => {
  const map: Record<string, CourseSlot[]> = {};
  for (const slot of slots.value) {
    (map[slot.course_id] ??= []).push(slot);
  }
  return map;
});

const bundles = computed(() =>
  semesterCourses.value.map((course) => ({
    course,
    slots: slotsByCourse.value[course.id] ?? []
  }))
);

const semesterWeekCount = computed(() =>
  selectedSemester.value ? semesterTotalWeeks(selectedSemester.value) : 0
);

function semesterRangeLabel(semester: Semester): string {
  return `${semester.start_date} ~ ${semester.end_date}`;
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
    const [semesterResult, courseResult, slotResult] = await Promise.all([
      supabase.from('semesters').select('*').order('start_date', { ascending: true }),
      supabase.from('courses').select('*').order('sort_order', { ascending: true }).order('name', { ascending: true }),
      supabase.from('course_slots').select('*').order('weekday', { ascending: true }).order('start_period', { ascending: true })
    ]);
    if (semesterResult.error) throw semesterResult.error;
    if (courseResult.error) throw courseResult.error;
    if (slotResult.error) throw slotResult.error;
    semesters.value = (semesterResult.data ?? []) as Semester[];
    courses.value = (courseResult.data ?? []) as Course[];
    slots.value = (slotResult.data ?? []) as CourseSlot[];
    await loadPaths();
    applyDefaults();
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
    const { data, error } = await getSupabase().from('course_private').select('course_id, materials_path');
    if (error) return;
    const map: Record<string, string> = {};
    for (const row of (data ?? []) as { course_id: string; materials_path: string }[]) {
      map[row.course_id] = row.materials_path;
    }
    paths.value = map;
  } catch {
    /* 私有路径失败时保持为空 */
  }
}

function applyDefaults() {
  const params = new URLSearchParams(window.location.search);
  const querySemester = params.get('semester');
  const defaultSemester = pickDefaultSemester(semesters.value);
  selectedSemesterId.value =
    querySemester && semesters.value.some((semester) => semester.id === querySemester)
      ? querySemester
      : (defaultSemester?.id ?? '');

  const queryCourse = params.get('course');
  if (queryCourse && courses.value.some((course) => course.id === queryCourse)) {
    highlightCourseId.value = queryCourse;
    nextTick(() => {
      document.getElementById(`course-${queryCourse}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }
}

onMounted(loadAll);

/* ------------------------------------------------------------------ */
/* 学期                                                                */
/* ------------------------------------------------------------------ */

function openSemesterCreate() {
  const today = new Date();
  const nextMonday = startOfWeek(addDays(today, 7));
  const endDate = addDays(nextMonday, 17 * 7 + 6);
  const year = today.getFullYear();
  const defaultName = today.getMonth() + 1 >= 7 ? `${year} 秋` : `${year} 春`;
  semesterForm.value = {
    id: '',
    name: defaultName,
    start: toDateOnly(nextMonday),
    end: toDateOnly(endDate)
  };
  semesterError.value = '';
  semesterModalOpen.value = true;
}

function openSemesterEdit() {
  const semester = selectedSemester.value;
  if (!semester) return;
  semesterForm.value = {
    id: semester.id,
    name: semester.name,
    start: semester.start_date,
    end: semester.end_date
  };
  semesterError.value = '';
  semesterModalOpen.value = true;
}

async function saveSemester() {
  semesterError.value = '';
  const name = semesterForm.value.name.trim();
  const start = semesterForm.value.start;
  const end = semesterForm.value.end;
  if (!name) {
    semesterError.value = '请填写学期名称';
    return;
  }
  if (!start || !end) {
    semesterError.value = '请选择开始和结束日期';
    return;
  }
  if (parseDateOnly(start).getDay() !== 1) {
    semesterError.value = '学期开始日期必须是周一';
    return;
  }
  if (end < start) {
    semesterError.value = '结束日期不能早于开始日期';
    return;
  }
  savingSemester.value = true;
  try {
    const supabase = getSupabase();
    if (semesterForm.value.id) {
      const { error } = await supabase
        .from('semesters')
        .update({ name, start_date: start, end_date: end })
        .eq('id', semesterForm.value.id);
      if (error) throw error;
    } else {
      const { data, error } = await supabase
        .from('semesters')
        .insert({ name, start_date: start, end_date: end })
        .select('id')
        .single();
      if (error) throw error;
      selectedSemesterId.value = (data as { id: string }).id;
    }
    semesterModalOpen.value = false;
    await loadAll();
    showToast('学期已保存');
  } catch (error) {
    semesterError.value = errorText(error);
  } finally {
    savingSemester.value = false;
  }
}

async function deleteSemester() {
  const semester = selectedSemester.value;
  if (!semester) return;
  if (!window.confirm(`删除学期「${semester.name}」？该学期的课程、时段和调课记录都会一起删除。`)) return;
  try {
    const { error } = await getSupabase().from('semesters').delete().eq('id', semester.id);
    if (error) throw error;
    selectedSemesterId.value = '';
    await loadAll();
    showToast('学期已删除');
  } catch (error) {
    showToast(errorText(error));
  }
}

/* ------------------------------------------------------------------ */
/* 课程                                                                */
/* ------------------------------------------------------------------ */

function openCourseCreate() {
  if (!selectedSemester.value) {
    showToast('请先新建并选择一个学期');
    return;
  }
  courseDraft.value = emptyCourseDraft();
  originalHtmlPath.value = null;
  courseError.value = '';
  courseModalOpen.value = true;
}

function openCourseEdit(course: Course) {
  const courseSlots = (slotsByCourse.value[course.id] ?? []).map((slot) => ({
    weekday: slot.weekday,
    start_period: slot.start_period,
    end_period: slot.end_period,
    week_type: slot.week_type,
    week_from: slot.week_from,
    week_to: slot.week_to,
    room: slot.room
  }));
  courseDraft.value = {
    id: course.id,
    name: course.name,
    classroom: course.classroom,
    credits: course.credits == null ? '' : String(course.credits),
    course_type: course.course_type,
    description: course.description,
    slots: courseSlots.length > 0 ? courseSlots : [defaultSlotDraft()],
    htmlPath: course.self_study_html_path,
    htmlName: course.self_study_html_name,
    materialsPath: paths.value[course.id] ?? ''
  };
  originalHtmlPath.value = course.self_study_html_path;
  courseError.value = '';
  courseModalOpen.value = true;
}

function addSlot() {
  courseDraft.value.slots.push(defaultSlotDraft());
}

function removeSlot(index: number) {
  courseDraft.value.slots.splice(index, 1);
}

async function saveCourse() {
  courseError.value = '';
  const draft = courseDraft.value;
  const name = draft.name.trim();
  if (!name) {
    courseError.value = '请填写课程名称';
    return;
  }
  for (let index = 0; index < draft.slots.length; index += 1) {
    const slot = draft.slots[index];
    if (slot.start_period > slot.end_period) {
      courseError.value = `第 ${index + 1} 个时段的开始节次不能晚于结束节次`;
      return;
    }
    if (slot.week_from > slot.week_to) {
      courseError.value = `第 ${index + 1} 个时段的起始周不能晚于结束周`;
      return;
    }
    if (slot.week_from < 1 || slot.week_to > 30) {
      courseError.value = `第 ${index + 1} 个时段的周次范围需在 1-30 之间`;
      return;
    }
  }
  const creditsText = String(draft.credits ?? '').trim();
  const credits = creditsText ? Number(creditsText) : null;
  if (credits != null && (!Number.isFinite(credits) || credits < 0)) {
    courseError.value = '学分格式不正确';
    return;
  }

  savingCourse.value = true;
  try {
    const supabase = getSupabase();
    const payload = {
      semester_id: selectedSemesterId.value,
      name,
      classroom: draft.classroom.trim(),
      credits,
      course_type: draft.course_type,
      description: draft.description,
      self_study_html_path: draft.htmlPath,
      self_study_html_name: draft.htmlName
    };

    let courseId = draft.id;
    if (courseId) {
      const { error } = await supabase.from('courses').update(payload).eq('id', courseId);
      if (error) throw error;
    } else {
      const { data, error } = await supabase
        .from('courses')
        .insert({ ...payload, sort_order: 0 })
        .select('id')
        .single();
      if (error) throw error;
      courseId = (data as { id: string }).id;
    }

    const { error: deleteSlotError } = await supabase.from('course_slots').delete().eq('course_id', courseId);
    if (deleteSlotError) throw deleteSlotError;

    if (draft.slots.length > 0) {
      const slotRows = draft.slots.map((slot) => ({
        course_id: courseId,
        weekday: slot.weekday,
        start_period: slot.start_period,
        end_period: slot.end_period,
        week_type: slot.week_type,
        week_from: slot.week_from,
        week_to: slot.week_to,
        room: slot.room.trim(),
        note: ''
      }));
      const { error: insertSlotError } = await supabase.from('course_slots').insert(slotRows);
      if (insertSlotError) throw insertSlotError;
    }

    const materialsPath = draft.materialsPath.trim();
    if (isOwner.value && materialsPath) {
      const { error } = await supabase
        .from('course_private')
        .upsert({ course_id: courseId, materials_path: materialsPath });
      if (error) throw error;
    } else {
      const { error } = await supabase.from('course_private').delete().eq('course_id', courseId);
      if (error) throw error;
    }

    if (originalHtmlPath.value && originalHtmlPath.value !== draft.htmlPath) {
      await supabase.storage.from('course-html').remove([originalHtmlPath.value]);
    }

    courseModalOpen.value = false;
    highlightCourseId.value = courseId;
    await loadAll();
    nextTick(() => {
      document.getElementById(`course-${courseId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    showToast('课程已保存');
  } catch (error) {
    courseError.value = errorText(error);
  } finally {
    savingCourse.value = false;
  }
}

async function deleteCourse(course: Course) {
  if (!window.confirm(`删除课程「${course.name}」？该课程的上课时段也会一起删除。`)) return;
  try {
    const supabase = getSupabase();
    if (course.self_study_html_path) {
      await supabase.storage.from('course-html').remove([course.self_study_html_path]);
    }
    const { error } = await supabase.from('courses').delete().eq('id', course.id);
    if (error) throw error;
    await loadAll();
    showToast('课程已删除');
  } catch (error) {
    showToast(errorText(error));
  }
}

/* ------------------------------------------------------------------ */
/* 自学 HTML / 资料路径                                                */
/* ------------------------------------------------------------------ */

function htmlViewerUrl(path: string | null): string {
  if (!path) return '';
  return `${withBase('/courses/self-study/')}?path=${encodeURIComponent(path)}`;
}

async function processHtmlFile(file: File) {
  if (!file) return;
  if (!/\.html?$/i.test(file.name)) {
    courseError.value = '自学页面仅支持 .html / .htm 文件';
    return;
  }
  uploadingHtml.value = true;
  courseError.value = '';
  try {
    const suffix = Math.random().toString(36).slice(2, 8);
    const objectPath = `course-html-${Date.now()}-${suffix}.html`;
    const { error } = await getSupabase()
      .storage.from('course-html')
      .upload(objectPath, file, { contentType: 'text/html', upsert: false });
    if (error) throw error;
    courseDraft.value.htmlPath = objectPath;
    courseDraft.value.htmlName = file.name;
    showToast('自学页面已上传，保存课程后生效');
  } catch (error) {
    courseError.value = errorText(error);
  } finally {
    uploadingHtml.value = false;
  }
}

async function onHtmlFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (file) await processHtmlFile(file);
}

async function onHtmlDrop(event: DragEvent) {
  htmlDragging.value = false;
  const file = event.dataTransfer?.files?.[0];
  if (file) await processHtmlFile(file);
}

async function removeHtmlFile() {
  const path = courseDraft.value.htmlPath;
  if (path && path !== originalHtmlPath.value) {
    await getSupabase().storage.from('course-html').remove([path]);
  }
  courseDraft.value.htmlPath = null;
  courseDraft.value.htmlName = null;
}

async function copyMaterialsPath(course: Course) {
  const path = paths.value[course.id];
  if (!path) return;
  try {
    await navigator.clipboard.writeText(path);
    showToast('已复制资料路径');
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = path;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      showToast('已复制资料路径');
    } catch {
      showToast('复制失败，请手动复制');
    }
  }
}

function closeSemesterModal() {
  if (savingSemester.value) return;
  semesterModalOpen.value = false;
}

function closeCourseModal() {
  if (savingCourse.value) return;
  courseModalOpen.value = false;
}
</script>

<template>
  <div class="wrap ws-page">
    <div v-if="!configured" class="ws-notice">
      尚未配置 Supabase。请在项目根目录的 <code>.env.local</code> 里填写
      <code>PUBLIC_SUPABASE_URL</code> 和 <code>PUBLIC_SUPABASE_ANON_KEY</code>，然后重启开发服务器。
    </div>

    <template v-else>
      <div class="sem-toolbar">
        <div class="sem-picker">
          <label for="semester-select">学期</label>
          <select id="semester-select" v-model="selectedSemesterId" class="ws-select sem-select">
            <option v-if="semesters.length === 0" value="">暂无学期</option>
            <option v-for="semester in semesters" :key="semester.id" :value="semester.id">
              {{ semester.name }}（{{ semesterRangeLabel(semester) }}）
            </option>
          </select>
          <span v-if="selectedSemester" class="sem-range">共 {{ semesterWeekCount }} 周</span>
        </div>
        <div v-if="isOwner" class="sem-actions">
          <button class="btn btn--sm" type="button" @click="openSemesterCreate">新建学期</button>
          <button v-if="selectedSemester" class="btn btn--sm" type="button" @click="openSemesterEdit">编辑学期</button>
          <button v-if="selectedSemester" class="btn btn--sm ws-danger-text" type="button" @click="deleteSemester">删除学期</button>
          <button v-if="selectedSemester" class="btn btn--primary btn--sm" type="button" @click="openCourseCreate">+ 新建课程</button>
        </div>
      </div>

      <div v-if="loading" class="ws-loading">加载中…</div>
      <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>
      <div v-else-if="semesters.length === 0" class="ws-empty">
        <strong>还没有学期</strong>
        {{ isOwner ? '点击右上角「新建学期」开始，学期开始日期必须是周一。' : '站主还没有添加学期，晚点再来看看。' }}
      </div>
      <div v-else-if="semesterCourses.length === 0" class="ws-empty">
        <strong>这个学期还没有课程</strong>
        {{ isOwner ? '点击右上角「新建课程」添加课程和上课时段。' : '站主还没有添加课程。' }}
      </div>

      <div v-else class="course-grid">
        <article
          v-for="bundle in bundles"
          :id="`course-${bundle.course.id}`"
          :key="bundle.course.id"
          class="course-card"
          :class="{ 'is-highlight': highlightCourseId === bundle.course.id }"
        >
          <div class="course-card__head">
            <h3>{{ bundle.course.name }}</h3>
            <span class="course-type" :class="`type-${bundle.course.course_type}`">
              {{ COURSE_TYPE_LABELS[bundle.course.course_type] }}
            </span>
          </div>

          <p class="course-meta">
            <span v-if="bundle.course.credits != null">{{ bundle.course.credits }} 学分</span>
            <span>{{ bundle.course.classroom || defaultRoom(bundle) || '教室未设置' }}</span>
          </p>

          <ul v-if="bundle.slots.length > 0" class="course-slots">
            <li v-for="slot in bundle.slots" :key="slot.id">{{ slotDescription(bundle, slot) }}</li>
          </ul>
          <p v-else class="course-slot-empty">还没有设置上课时段</p>

          <p v-if="bundle.course.description" class="course-desc"><LinkedText :text="bundle.course.description" /></p>

          <div v-if="bundle.course.self_study_html_path || (isOwner && paths[bundle.course.id])" class="course-links">
            <a
              v-if="bundle.course.self_study_html_path"
              class="course-link"
              :href="htmlViewerUrl(bundle.course.self_study_html_path)"
              target="_blank"
              rel="noopener noreferrer"
            >
              自学页面 ↗
            </a>
            <span v-if="isOwner && paths[bundle.course.id]" class="course-private">
              <span class="course-private__label">资料路径</span>
              <code :title="paths[bundle.course.id]">{{ paths[bundle.course.id] }}</code>
              <button class="btn btn--sm" type="button" @click="copyMaterialsPath(bundle.course)">复制</button>
            </span>
          </div>

          <div v-if="isOwner" class="course-actions">
            <button class="btn btn--sm" type="button" @click="openCourseEdit(bundle.course)">编辑</button>
            <button class="btn btn--sm ws-danger-text" type="button" @click="deleteCourse(bundle.course)">删除</button>
          </div>
        </article>
      </div>
    </template>

    <!-- 学期弹窗 -->
    <div v-if="semesterModalOpen" class="ws-modal-backdrop" @click.self="closeSemesterModal">
      <div class="ws-modal" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ semesterForm.id ? '编辑学期' : '新建学期' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeSemesterModal">×</button>
        </div>
        <form @submit.prevent="saveSemester">
          <div class="ws-modal-body">
            <div class="ws-field">
              <label for="semester-name">学期名称 *</label>
              <input id="semester-name" v-model="semesterForm.name" class="ws-input" maxlength="40" placeholder="例如：2026 秋" required />
            </div>
            <div class="ws-field-row">
              <div class="ws-field">
                <label for="semester-start">开始日期 *（必须是周一）</label>
                <input id="semester-start" v-model="semesterForm.start" class="ws-input" type="date" required />
              </div>
              <div class="ws-field">
                <label for="semester-end">结束日期 *</label>
                <input id="semester-end" v-model="semesterForm.end" class="ws-input" type="date" required />
              </div>
            </div>
            <p class="ws-hint">学期起始日必须是周一，它同时也是教学第 1 周的周一。</p>
            <p v-if="semesterError" class="ws-error">{{ semesterError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeSemesterModal">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="savingSemester">
              {{ savingSemester ? '保存中…' : '保存' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- 课程弹窗 -->
    <div v-if="courseModalOpen" class="ws-modal-backdrop" @click.self="closeCourseModal">
      <div class="ws-modal ws-modal--wide" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>{{ courseDraft.id ? '编辑课程' : '新建课程' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeCourseModal">×</button>
        </div>
        <form @submit.prevent="saveCourse">
          <div class="ws-modal-body">
            <div class="ws-field-row">
              <div class="ws-field">
                <label for="course-name">课程名称 *</label>
                <input id="course-name" v-model="courseDraft.name" class="ws-input" maxlength="80" required />
              </div>
              <div class="ws-field">
                <label for="course-type">课程类型</label>
                <select id="course-type" v-model="courseDraft.course_type" class="ws-select">
                  <option value="required">必修课</option>
                  <option value="limited_elective">限选课</option>
                  <option value="elective">选修课</option>
                </select>
              </div>
            </div>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="course-classroom">默认教室</label>
                <input id="course-classroom" v-model="courseDraft.classroom" class="ws-input" maxlength="60" placeholder="例如：二教 101" />
              </div>
              <div class="ws-field">
                <label for="course-credits">学分</label>
                <input id="course-credits" v-model="courseDraft.credits" class="ws-input" type="number" min="0" step="0.5" placeholder="例如：3" />
              </div>
            </div>

            <div class="ws-field">
              <label for="course-desc">课程介绍（可选）</label>
              <textarea id="course-desc" v-model="courseDraft.description" class="ws-textarea" rows="2" maxlength="5000"></textarea>
            </div>

            <div class="ws-field">
              <div class="field-head">
                <label>上课时段 *</label>
                <button class="btn btn--sm" type="button" @click="addSlot">+ 添加时段</button>
              </div>
              <div class="slot-list">
                <div v-for="(slot, index) in courseDraft.slots" :key="index" class="slot-row">
                  <select v-model.number="slot.weekday" class="ws-select" aria-label="星期">
                    <option v-for="(label, dayIndex) in WEEKDAY_LABELS" :key="dayIndex + 1" :value="dayIndex + 1">{{ label }}</option>
                  </select>
                  <select v-model.number="slot.start_period" class="ws-select" aria-label="开始节次">
                    <option v-for="period in PERIODS" :key="period" :value="period">第 {{ period }} 节</option>
                  </select>
                  <span class="slot-sep">-</span>
                  <select v-model.number="slot.end_period" class="ws-select" aria-label="结束节次">
                    <option v-for="period in PERIODS" :key="period" :value="period">第 {{ period }} 节</option>
                  </select>
                  <select v-model="slot.week_type" class="ws-select" aria-label="单双周">
                    <option value="all">全周</option>
                    <option value="odd">单周</option>
                    <option value="even">双周</option>
                  </select>
                  <label class="slot-week">
                    <input v-model.number="slot.week_from" class="ws-input ws-input--tiny" type="number" min="1" max="30" aria-label="起始周" />
                    <span>-</span>
                    <input v-model.number="slot.week_to" class="ws-input ws-input--tiny" type="number" min="1" max="30" aria-label="结束周" />
                    <span>周</span>
                  </label>
                  <input v-model="slot.room" class="ws-input slot-room" maxlength="60" placeholder="教室（可空）" aria-label="教室" />
                  <button class="ddl-icon-btn is-danger" type="button" title="删除时段" aria-label="删除时段" @click="removeSlot(index)">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
                    </svg>
                  </button>
                </div>
              </div>
              <p class="ws-hint">教室留空时：使用课程默认教室；若课程默认教室也为空，则使用第一个填了教室的时段。</p>
            </div>

            <div class="ws-field">
              <div class="field-head">
                <label>自学 HTML（可选）</label>
              </div>
              <label
                class="upload-dropzone upload-dropzone--compact"
                :class="{ 'is-dragging': htmlDragging }"
                @dragenter.prevent="htmlDragging = true"
                @dragover.prevent="htmlDragging = true"
                @dragleave.prevent="htmlDragging = false"
                @drop.prevent="onHtmlDrop"
              >
                <input type="file" accept=".html,.htm,text/html" hidden :disabled="uploadingHtml" @change="onHtmlFileChange" />
                <span class="upload-dropzone__name">
                  {{ uploadingHtml ? '上传中…' : '点击选择 HTML，或直接拖入这里' }}
                </span>
                <span class="upload-dropzone__hint">支持 .html / .htm；上传后保存课程生效</span>
              </label>
              <div v-if="courseDraft.htmlPath" class="html-row">
                <span class="html-row__name">{{ courseDraft.htmlName || courseDraft.htmlPath }}</span>
                <a class="btn btn--sm" :href="htmlViewerUrl(courseDraft.htmlPath)" target="_blank" rel="noopener noreferrer">打开 ↗</a>
                <button class="btn btn--sm ws-danger-text" type="button" @click="removeHtmlFile">移除</button>
              </div>
              <p v-else class="ws-hint">上传后保存课程，课程卡片上会出现「自学页面」链接。</p>
            </div>

            <div v-if="isOwner" class="ws-field">
              <label for="course-materials">资料路径（仅自己可见）</label>
              <input id="course-materials" v-model="courseDraft.materialsPath" class="ws-input" placeholder="D:\class\os" />
              <p class="ws-hint">游客看不到这个路径；保存后可在课程卡片上点「复制」。</p>
            </div>

            <p v-if="courseError" class="ws-error">{{ courseError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeCourseModal">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="savingCourse">
              {{ savingCourse ? '保存中…' : '保存' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="toast" class="ws-toast">{{ toast }}</div>
  </div>
</template>
