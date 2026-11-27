/**
 * 课表 / 学期 纯函数
 *
 * 规则：
 * - 学期起始固定是周一；第 1 周 = 起始那一周。
 * - 周次从 1 开始，按日期计算：week = floor((date - 第1周周一) / 7) + 1。
 * - 课表由 course_slots 生成基础课次，再叠加 course_adjustments（停课/调课/补课）。
 * - 这些函数不依赖 Vue / Supabase，方便单测。
 */

import type { Course, CourseAdjustment, CourseSlot, Semester } from './types';

export const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
export const PERIODS = Array.from({ length: 13 }, (_, index) => index + 1);

/** 每节课开始时间（学校时间表） */
export const PERIOD_START_TIMES: Record<number, string> = {
  1: '8:00',
  2: '8:50',
  3: '9:50',
  4: '10:40',
  5: '11:30',
  6: '14:00',
  7: '14:50',
  8: '15:50',
  9: '16:40',
  10: '17:30',
  11: '19:00',
  12: '19:50',
  13: '20:40'
};

/** 每节课结束时间（45 分钟一节） */
export const PERIOD_END_TIMES: Record<number, string> = {
  1: '8:45',
  2: '9:35',
  3: '10:35',
  4: '11:25',
  5: '12:15',
  6: '14:45',
  7: '15:35',
  8: '16:35',
  9: '17:25',
  10: '18:15',
  11: '19:45',
  12: '20:35',
  13: '21:25'
};

export interface CourseBundle {
  course: Course;
  slots: CourseSlot[];
}

export interface TimetableBlock {
  key: string;
  course: Course;
  date: string; // YYYY-MM-DD
  weekday: number; // 1-7
  startPeriod: number;
  endPeriod: number;
  room: string;
  kind: 'class' | 'moved' | 'makeup';
  adjustmentId?: string;
  slotId?: string;
}

export interface PositionedBlock extends TimetableBlock {
  lane: number;
  lanes: number;
}

/* ------------------------------------------------------------------ */
/* 日期工具                                                            */
/* ------------------------------------------------------------------ */

export function parseDateOnly(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, (month ?? 1) - 1, day ?? 1);
}

export function toDateOnly(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayDateOnly(): string {
  return toDateOnly(new Date());
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfWeek(date: Date): Date {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (day.getDay() + 6) % 7; // 周一 = 0
  return addDays(day, -offset);
}

export function weekdayOf(date: Date): number {
  return ((date.getDay() + 6) % 7) + 1;
}

export function formatMonthDay(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatDateRange(start: Date, end: Date): string {
  return `${formatMonthDay(start)} - ${formatMonthDay(end)}`;
}

/* ------------------------------------------------------------------ */
/* 学期                                                                */
/* ------------------------------------------------------------------ */

export function semesterStartMonday(semester: Semester): Date {
  return startOfWeek(parseDateOnly(semester.start_date));
}

export function semesterTotalWeeks(semester: Semester): number {
  const start = semesterStartMonday(semester);
  const end = parseDateOnly(semester.end_date);
  const days = Math.floor((end.getTime() - start.getTime()) / 86400000) + 1;
  return Math.max(1, Math.ceil(days / 7));
}

/** 某天属于该学期第几周；不在学期内返回 0 */
export function semesterWeekForDate(semester: Semester, date: Date): number {
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const start = semesterStartMonday(semester);
  const end = parseDateOnly(semester.end_date);
  if (day < start || day > end) return 0;
  const week = Math.floor((day.getTime() - start.getTime()) / 86400000 / 7) + 1;
  return week >= 1 && week <= semesterTotalWeeks(semester) ? week : 0;
}

export function weekStartDate(semester: Semester, week: number): Date {
  return addDays(semesterStartMonday(semester), (week - 1) * 7);
}

export function weekDates(semester: Semester, week: number): Date[] {
  const start = weekStartDate(semester, week);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

export function findCurrentSemester(semesters: Semester[], date = new Date()): Semester | null {
  const day = toDateOnly(date);
  return semesters.find((semester) => semester.start_date <= day && day <= semester.end_date) ?? null;
}

/** 默认选中的学期：当前学期 → 最近开始的学期 → 最早的未来学期 → 第一个 */
export function pickDefaultSemester(semesters: Semester[], date = new Date()): Semester | null {
  if (semesters.length === 0) return null;
  const current = findCurrentSemester(semesters, date);
  if (current) return current;
  const day = toDateOnly(date);
  const past = semesters
    .filter((semester) => semester.start_date <= day)
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
  if (past.length > 0) return past[0];
  const future = [...semesters].sort((a, b) => a.start_date.localeCompare(b.start_date));
  return future[0];
}

/* ------------------------------------------------------------------ */
/* 课程时段与教室                                                      */
/* ------------------------------------------------------------------ */

export function isSlotActiveInWeek(slot: CourseSlot, week: number): boolean {
  if (week < slot.week_from || week > slot.week_to) return false;
  if (slot.week_type === 'odd') return week % 2 === 1;
  if (slot.week_type === 'even') return week % 2 === 0;
  return true;
}

/** 教室规则：时段教室 > 课程默认教室 > 该课程第一个填了教室的时段 */
export function effectiveRoom(course: Course, slot: CourseSlot | null, slots: CourseSlot[]): string {
  if (slot && slot.room.trim()) return slot.room.trim();
  if (course.classroom.trim()) return course.classroom.trim();
  const firstWithRoom = [...slots]
    .sort((a, b) => a.start_period - b.start_period)
    .find((item) => item.room.trim());
  return firstWithRoom ? firstWithRoom.room.trim() : '';
}

export function defaultRoom(bundle: CourseBundle): string {
  return effectiveRoom(bundle.course, null, bundle.slots);
}

export function formatPeriodRange(start: number, end: number): string {
  return start === end ? `第 ${start} 节` : `第 ${start}-${end} 节`;
}

export function formatPeriodTime(start: number, end: number): string {
  return `${PERIOD_START_TIMES[start] ?? ''}-${PERIOD_END_TIMES[end] ?? ''}`;
}

export function weekLabel(week: number): string {
  return `第 ${week} 周`;
}

export function formatWeekRange(semester: Semester, week: number): string {
  const dates = weekDates(semester, week);
  return formatDateRange(dates[0], dates[6]);
}

export function slotDescription(bundle: CourseBundle, slot: CourseSlot): string {
  const parity = slot.week_type === 'all' ? '' : slot.week_type === 'odd' ? ' · 单周' : ' · 双周';
  const room = effectiveRoom(bundle.course, slot, bundle.slots);
  return `${WEEKDAY_LABELS[slot.weekday - 1]} ${formatPeriodRange(slot.start_period, slot.end_period)} · 第 ${slot.week_from}-${slot.week_to} 周${parity}${room ? ` · ${room}` : ''}`;
}

/* ------------------------------------------------------------------ */
/* 课表生成（基础 + 调课/补课/停课）                                    */
/* ------------------------------------------------------------------ */

function removeSourceBlocks(blocks: TimetableBlock[], adjustment: CourseAdjustment): void {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (block.course.id !== adjustment.course_id) continue;
    if (block.adjustmentId) continue;
    if (adjustment.source_start_period != null && block.startPeriod !== adjustment.source_start_period) continue;
    if (adjustment.source_end_period != null && block.endPeriod !== adjustment.source_end_period) continue;
    blocks.splice(index, 1);
  }
}

/**
 * 计算某一天实际要上的课（含调课/补课/停课后的结果）。
 * 日期不在学期内时返回空数组。
 */
export function blocksForDate(
  bundles: CourseBundle[],
  adjustments: CourseAdjustment[],
  semester: Semester,
  date: Date
): TimetableBlock[] {
  const dateString = toDateOnly(date);
  const week = semesterWeekForDate(semester, date);
  if (!week) return [];

  const weekday = weekdayOf(date);
  const blocks: TimetableBlock[] = [];

  for (const bundle of bundles) {
    for (const slot of bundle.slots) {
      if (slot.weekday !== weekday) continue;
      if (!isSlotActiveInWeek(slot, week)) continue;
      blocks.push({
        key: `slot:${slot.id}:${dateString}`,
        course: bundle.course,
        date: dateString,
        weekday,
        startPeriod: slot.start_period,
        endPeriod: slot.end_period,
        room: effectiveRoom(bundle.course, slot, bundle.slots),
        kind: 'class',
        slotId: slot.id
      });
    }
  }

  for (const adjustment of adjustments) {
    const bundle = bundles.find((item) => item.course.id === adjustment.course_id);
    if (!bundle) continue;

    if (
      (adjustment.kind === 'cancel' || adjustment.kind === 'move') &&
      adjustment.source_date === dateString
    ) {
      removeSourceBlocks(blocks, adjustment);
    }

    if (
      (adjustment.kind === 'move' || adjustment.kind === 'makeup') &&
      adjustment.target_date === dateString
    ) {
      blocks.push({
        key: `adj:${adjustment.id}`,
        course: bundle.course,
        date: dateString,
        weekday,
        startPeriod: adjustment.target_start_period ?? 1,
        endPeriod: adjustment.target_end_period ?? adjustment.target_start_period ?? 1,
        room: adjustment.room.trim() || defaultRoom(bundle),
        kind: adjustment.kind === 'move' ? 'moved' : 'makeup',
        adjustmentId: adjustment.id
      });
    }
  }

  return blocks.sort(
    (a, b) =>
      a.startPeriod - b.startPeriod ||
      a.endPeriod - b.endPeriod ||
      a.course.name.localeCompare(b.course.name)
  );
}

/** 计算某一周的课表（7 天展开） */
export function blocksForWeek(
  bundles: CourseBundle[],
  adjustments: CourseAdjustment[],
  semester: Semester,
  week: number
): TimetableBlock[] {
  return weekDates(semester, week).flatMap((date) =>
    blocksForDate(bundles, adjustments, semester, date)
  );
}

/** 同一时段重叠的课程按 lane 排开，避免完全盖住 */
export function layoutDayBlocks(blocks: TimetableBlock[]): PositionedBlock[] {
  const sorted = [...blocks].sort(
    (a, b) => a.startPeriod - b.startPeriod || a.endPeriod - b.endPeriod
  );
  const laneEnds: number[] = [];
  const placed: PositionedBlock[] = [];

  for (const block of sorted) {
    let lane = laneEnds.findIndex((end) => end < block.startPeriod);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(block.endPeriod);
    } else {
      laneEnds[lane] = block.endPeriod;
    }
    placed.push({ ...block, lane, lanes: 1 });
  }

  const lanes = Math.max(1, laneEnds.length);
  return placed.map((block) => ({ ...block, lanes }));
}

export function adjustmentLabel(kind: CourseAdjustment['kind']): string {
  if (kind === 'cancel') return '停课';
  if (kind === 'move') return '调课';
  return '补课';
}

export function adjustmentDescription(adjustment: CourseAdjustment, bundle: CourseBundle | undefined): string {
  const courseName = bundle?.course.name ?? '未知课程';
  const source = adjustment.source_date
    ? `${adjustment.source_date}${adjustment.source_start_period ? ` 第 ${adjustment.source_start_period}-${adjustment.source_end_period ?? adjustment.source_start_period} 节` : ''}`
    : '';
  const target = adjustment.target_date
    ? `${adjustment.target_date} 第 ${adjustment.target_start_period ?? '?'}-${adjustment.target_end_period ?? adjustment.target_start_period ?? '?'} 节`
    : '';
  if (adjustment.kind === 'cancel') return `${courseName}：${source} 停课`;
  if (adjustment.kind === 'move') return `${courseName}：${source} → ${target}`;
  return `${courseName}：${target} 补课`;
}
