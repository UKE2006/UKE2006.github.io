/**
 * 工作区数据库类型（手动维护）
 * 之后也可以用 `supabase gen types typescript` 自动生成。
 */

export type DdlKind = 'homework' | 'event';
export type DdlStatus = 'todo' | 'unsubmitted' | 'done';

export interface DdlItem {
  id: string;
  kind: DdlKind;
  title: string;
  category: string;
  due_at: string;
  status: DdlStatus;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface DdlPrivateRow {
  ddl_id: string;
  folder_path: string;
}

export type CourseType = 'required' | 'limited_elective' | 'elective';
export type WeekType = 'all' | 'odd' | 'even';
export type AdjustmentKind = 'move' | 'makeup' | 'cancel';

export interface Semester {
  id: string;
  name: string;
  start_date: string; // YYYY-MM-DD（周一）
  end_date: string; // YYYY-MM-DD
  created_at: string;
  updated_at: string;
}

export interface Course {
  id: string;
  semester_id: string;
  name: string;
  classroom: string;
  credits: number | null;
  course_type: CourseType;
  description: string;
  self_study_html_path: string | null;
  self_study_html_name: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface CourseSlot {
  id: string;
  course_id: string;
  weekday: number; // 1=周一 … 7=周日
  start_period: number; // 1-13
  end_period: number;
  week_type: WeekType;
  week_from: number;
  week_to: number;
  room: string;
  note: string;
  created_at: string;
}

export interface CourseAdjustment {
  id: string;
  semester_id: string;
  course_id: string;
  kind: AdjustmentKind;
  source_date: string | null;
  source_start_period: number | null;
  source_end_period: number | null;
  target_date: string | null;
  target_start_period: number | null;
  target_end_period: number | null;
  room: string;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface CoursePrivateRow {
  course_id: string;
  materials_path: string;
}

export interface Goal {
  id: string;
  title: string;
  description: string;
  target_date: string | null;
  done: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface GoalMilestone {
  id: string;
  goal_id: string;
  title: string;
  done: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface Material {
  id: string;
  title: string;
  description: string;
  category: string;
  file_path: string;
  file_name: string;
  file_size: number | null;
  mime_type: string | null;
  created_at: string;
}

export interface Note {
  id: string;
  title: string;
  summary: string;
  content_md: string;
  tags: string[];
  published: boolean;
  created_at: string;
  updated_at: string;
}

export interface LinkItem {
  id: string;
  title: string;
  url: string;
  description: string;
  category: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
}
