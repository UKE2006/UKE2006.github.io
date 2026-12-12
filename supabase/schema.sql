-- =====================================================================
-- 个人工作区 · Supabase 初始化脚本
--
-- 使用步骤：
--   1. 打开 Supabase Dashboard → SQL Editor → New query
--   2. 把本文件全部粘贴进去
--   3. 找到文件最后的 OWNER_EMAIL，改成你的登录邮箱（与 Auth → Users 里创建的一致）
--   4. 点击 Run
--
-- 特性：
--   * 公开数据所有人可读，写操作仅站主（app_owners 白名单 + RLS）
--   * DDL 文件夹路径、课程资料路径放在独立私有表，游客永远读不到
--   * Storage 桶：note-images / materials / course-html，公开读、仅站主写
--   * 脚本可重复执行（会先删除同名 policy / trigger）
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 0. 权限基础
-- ---------------------------------------------------------------------
create table if not exists public.app_owners (
  email text primary key,
  note text,
  created_at timestamptz not null default now()
);
alter table public.app_owners enable row level security;
-- 故意不建任何 policy：anon/authenticated 都读不到；仅 security definer 函数内部可用

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1
    from public.app_owners
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$fn$;

grant execute on function public.is_owner() to anon, authenticated;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $fn$
begin
  new.updated_at = now();
  return new;
end;
$fn$;

-- ---------------------------------------------------------------------
-- 1. DDL（作业 / 事件）
-- ---------------------------------------------------------------------
create table if not exists public.ddl_items (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('homework', 'event')),
  title text not null check (length(btrim(title)) > 0),
  category text not null default '',
  due_at timestamptz not null,
  status text not null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ddl_status_valid check (
    (kind = 'homework' and status in ('todo', 'unsubmitted', 'done'))
    or (kind = 'event' and status in ('todo', 'done'))
  )
);
create index if not exists ddl_items_due_idx on public.ddl_items (due_at);

-- 私有：DDL 文件夹路径（仅作业使用，游客不可读）
create table if not exists public.ddl_private (
  ddl_id uuid primary key references public.ddl_items (id) on delete cascade,
  folder_path text not null check (length(btrim(folder_path)) > 0)
);

alter table public.ddl_items enable row level security;
alter table public.ddl_private enable row level security;

drop policy if exists "ddl public read" on public.ddl_items;
create policy "ddl public read" on public.ddl_items
  for select using (true);

drop policy if exists "ddl owner write" on public.ddl_items;
create policy "ddl owner write" on public.ddl_items
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists "ddl private owner" on public.ddl_private;
create policy "ddl private owner" on public.ddl_private
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists ddl_items_touch on public.ddl_items;
create trigger ddl_items_touch
  before update on public.ddl_items
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 2. 长期目标
-- ---------------------------------------------------------------------
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  description text not null default '',
  target_date date,
  done boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists goals_sort_idx on public.goals (done, sort_order, created_at);

alter table public.goals enable row level security;

drop policy if exists "goals public read" on public.goals;
create policy "goals public read" on public.goals
  for select using (true);

drop policy if exists "goals owner write" on public.goals;
create policy "goals owner write" on public.goals
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists goals_touch on public.goals;
create trigger goals_touch
  before update on public.goals
  for each row execute function public.touch_updated_at();

-- 阶段性目标（长期目标下的子任务）
create table if not exists public.goal_milestones (
  id uuid primary key default gen_random_uuid(),
  goal_id uuid not null references public.goals (id) on delete cascade,
  title text not null check (length(btrim(title)) > 0),
  done boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists goal_milestones_goal_idx
  on public.goal_milestones (goal_id, done, sort_order, created_at);

alter table public.goal_milestones enable row level security;

drop policy if exists "goal_milestones public read" on public.goal_milestones;
create policy "goal_milestones public read" on public.goal_milestones
  for select using (true);

drop policy if exists "goal_milestones owner write" on public.goal_milestones;
create policy "goal_milestones owner write" on public.goal_milestones
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists goal_milestones_touch on public.goal_milestones;
create trigger goal_milestones_touch
  before update on public.goal_milestones
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 3. 学期
-- ---------------------------------------------------------------------
create table if not exists public.semesters (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  start_date date not null,
  end_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint semester_start_monday check (extract(isodow from start_date) = 1),
  constraint semester_date_range check (end_date >= start_date)
);
create index if not exists semesters_dates_idx on public.semesters (start_date, end_date);

alter table public.semesters enable row level security;

drop policy if exists "semesters public read" on public.semesters;
create policy "semesters public read" on public.semesters
  for select using (true);

drop policy if exists "semesters owner write" on public.semesters;
create policy "semesters owner write" on public.semesters
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists semesters_touch on public.semesters;
create trigger semesters_touch
  before update on public.semesters
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 4. 课程
-- ---------------------------------------------------------------------
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  semester_id uuid not null references public.semesters (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  classroom text not null default '',
  credits numeric(3, 1) check (credits is null or credits >= 0),
  course_type text not null default 'required'
    check (course_type in ('required', 'limited_elective', 'elective')),
  description text not null default '',
  self_study_html_path text,
  self_study_html_name text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists courses_semester_idx on public.courses (semester_id, sort_order);

-- 私有：课程资料路径（仅站主）
create table if not exists public.course_private (
  course_id uuid primary key references public.courses (id) on delete cascade,
  materials_path text not null check (length(btrim(materials_path)) > 0)
);

alter table public.courses enable row level security;
alter table public.course_private enable row level security;

drop policy if exists "courses public read" on public.courses;
create policy "courses public read" on public.courses
  for select using (true);

drop policy if exists "courses owner write" on public.courses;
create policy "courses owner write" on public.courses
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop policy if exists "course private owner" on public.course_private;
create policy "course private owner" on public.course_private
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists courses_touch on public.courses;
create trigger courses_touch
  before update on public.courses
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 5. 课程时段（星期几 + 节次 + 周次 + 单双周 + 教室）
-- ---------------------------------------------------------------------
create table if not exists public.course_slots (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_period smallint not null check (start_period between 1 and 13),
  end_period smallint not null check (end_period between 1 and 13),
  week_type text not null default 'all' check (week_type in ('all', 'odd', 'even')),
  week_from smallint not null check (week_from between 1 and 30),
  week_to smallint not null check (week_to between 1 and 30),
  room text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  constraint slot_week_order check (week_to >= week_from),
  constraint slot_period_order check (end_period >= start_period)
);
create index if not exists course_slots_course_idx on public.course_slots (course_id);

alter table public.course_slots enable row level security;

drop policy if exists "course slots public read" on public.course_slots;
create policy "course slots public read" on public.course_slots
  for select using (true);

drop policy if exists "course slots owner write" on public.course_slots;
create policy "course slots owner write" on public.course_slots
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

-- ---------------------------------------------------------------------
-- 6. 调课 / 补课 / 停课
--    基础课表由 course_slots 生成，本表只记录例外
-- ---------------------------------------------------------------------
create table if not exists public.course_adjustments (
  id uuid primary key default gen_random_uuid(),
  semester_id uuid not null references public.semesters (id) on delete cascade,
  course_id uuid not null references public.courses (id) on delete cascade,
  kind text not null check (kind in ('move', 'makeup', 'cancel')),
  source_date date,
  source_start_period smallint check (source_start_period between 1 and 13),
  source_end_period smallint check (source_end_period between 1 and 13),
  target_date date,
  target_start_period smallint check (target_start_period between 1 and 13),
  target_end_period smallint check (target_end_period between 1 and 13),
  room text not null default '',
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint adjustment_fields check (
    (kind = 'makeup' and target_date is not null and target_start_period is not null and target_end_period is not null)
    or (kind = 'move' and source_date is not null and target_date is not null
        and target_start_period is not null and target_end_period is not null)
    or (kind = 'cancel' and source_date is not null)
  ),
  constraint adjustment_target_order check (
    target_start_period is null or target_end_period is null or target_end_period >= target_start_period
  )
);
create index if not exists course_adjustments_semester_idx on public.course_adjustments (semester_id, target_date);

alter table public.course_adjustments enable row level security;

drop policy if exists "course adjustments public read" on public.course_adjustments;
create policy "course adjustments public read" on public.course_adjustments
  for select using (true);

drop policy if exists "course adjustments owner write" on public.course_adjustments;
create policy "course adjustments owner write" on public.course_adjustments
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists course_adjustments_touch on public.course_adjustments;
create trigger course_adjustments_touch
  before update on public.course_adjustments
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 7. VP 记录
-- ---------------------------------------------------------------------
create table if not exists public.vp_records (
  id uuid primary key default gen_random_uuid(),
  contest_name text not null check (length(btrim(contest_name)) > 0),
  contest_type text not null default 'ICPC' check (contest_type in ('ICPC', 'CCPC', '邀请赛', '省赛', '女赛', '校赛', 'other')),
  contest_date date,
  team_name text,
  team_org text,
  rank integer check (rank is null or rank > 0),
  total_teams integer check (total_teams is null or total_teams > 0),
  solved integer check (solved is null or solved >= 0),
  total_problems integer check (total_problems is null or total_problems > 0),
  penalty numeric(10, 1) check (penalty is null or penalty >= 0),
  gold_line integer check (gold_line is null or gold_line > 0),
  silver_line integer check (silver_line is null or silver_line > 0),
  bronze_line integer check (bronze_line is null or bronze_line > 0),
  contest_url text,
  notes text not null default '',
  selected_team_index integer,
  raw_srk jsonb not null,
  raw_session jsonb,
  problem_meta jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists vp_records_created_idx on public.vp_records (created_at desc);

alter table public.vp_records enable row level security;

drop policy if exists "vp public read" on public.vp_records;
create policy "vp public read" on public.vp_records
  for select using (true);

drop policy if exists "vp owner write" on public.vp_records;
create policy "vp owner write" on public.vp_records
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists vp_records_touch on public.vp_records;
create trigger vp_records_touch
  before update on public.vp_records
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 8. 笔记
-- ---------------------------------------------------------------------
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  summary text not null default '',
  content_md text not null default '',
  tags text[] not null default '{}',
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_created_idx on public.notes (created_at desc);

alter table public.notes enable row level security;

drop policy if exists "notes public read" on public.notes;
create policy "notes public read" on public.notes
  for select using (published);

drop policy if exists "notes owner write" on public.notes;
create policy "notes owner write" on public.notes
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists notes_touch on public.notes;
create trigger notes_touch
  before update on public.notes
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 9. 资料
-- ---------------------------------------------------------------------
create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  description text not null default '',
  category text not null default '未分类',
  file_path text not null,
  file_name text not null,
  file_size bigint check (file_size is null or file_size >= 0),
  mime_type text,
  created_at timestamptz not null default now()
);
create index if not exists materials_created_idx on public.materials (created_at desc);

alter table public.materials enable row level security;

drop policy if exists "materials public read" on public.materials;
create policy "materials public read" on public.materials
  for select using (true);

drop policy if exists "materials owner write" on public.materials;
create policy "materials owner write" on public.materials
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

-- ---------------------------------------------------------------------
-- 9.5 常用链接
-- ---------------------------------------------------------------------
create table if not exists public.links (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) > 0),
  url text not null check (url ~* '^https?://'),
  description text not null default '',
  category text not null default '未分类',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint links_url_unique unique (url)
);
create index if not exists links_sort_idx on public.links (sort_order, created_at);

alter table public.links enable row level security;

drop policy if exists "links public read" on public.links;
create policy "links public read" on public.links
  for select using (true);

drop policy if exists "links owner write" on public.links;
create policy "links owner write" on public.links
  for all to authenticated
  using (public.is_owner())
  with check (public.is_owner());

drop trigger if exists links_touch on public.links;
create trigger links_touch
  before update on public.links
  for each row execute function public.touch_updated_at();

insert into public.links (title, url, description, category, sort_order)
values
  ('教务处', 'https://jwc.seu.edu.cn/', '东南大学教务处', '东南大学相关', 10),
  ('选课系统', 'https://newxk.urp.seu.edu.cn/xsxk/profile/index.html', '学生选课入口', '东南大学相关', 20),
  ('竞赛管理', 'https://srtp.seu.edu.cn/xkjs/app/dashboard/publishedMatch', 'SRTP 竞赛报名与管理', '东南大学相关', 30),
  ('课外研学讲座', 'https://srtp.seu.edu.cn/event/app/student/projects', 'SRTP 课外研学讲座', '东南大学相关', 40),
  ('QOJ', 'https://qoj.ac/', 'QOJ 题库与比赛', 'CPC/OI 相关', 100),
  ('Codeforces', 'https://codeforces.com/', 'Codeforces', 'CPC/OI 相关', 110),
  ('ICPC 外榜', 'https://board.xcpcio.com/', 'ICPC Series Competition Leaderboard', 'CPC/OI 相关', 120),
  ('CCPC 外榜', 'https://rank.iccpc.cn/', 'CCPC 外榜', 'CPC/OI 相关', 130),
  ('OI-wiki', 'https://oi-wiki.org/', 'OI Wiki', 'CPC/OI 相关', 140),
  ('ICPC 北京总部', 'https://icpc.pku.edu.cn/index.htm', 'ICPC 北京总部', 'CPC/OI 相关', 150),
  ('ICPC 官网', 'https://icpc.global/', 'The ICPC International Collegiate Programming Contest', 'CPC/OI 相关', 160),
  ('RankLand', 'https://rl.algoux.cn/collection/official', '榜单合集', 'CPC/OI 相关', 170)
on conflict (url) do nothing;

-- ---------------------------------------------------------------------
-- 10. 显式授权（Supabase 默认通常已有；这里写清楚避免歧义）
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

grant select on
  public.ddl_items,
  public.goals,
  public.goal_milestones,
  public.semesters,
  public.courses,
  public.course_slots,
  public.course_adjustments,
  public.vp_records,
  public.notes,
  public.materials,
  public.links
to anon, authenticated;

grant select, insert, update, delete on
  public.ddl_items,
  public.goals,
  public.goal_milestones,
  public.semesters,
  public.courses,
  public.course_slots,
  public.course_adjustments,
  public.vp_records,
  public.notes,
  public.materials,
  public.links,
  public.ddl_private,
  public.course_private
to authenticated;

-- ---------------------------------------------------------------------
-- 11. Storage 桶（公开读、仅站主写）
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('note-images', 'note-images', true),
  ('materials', 'materials', true),
  ('course-html', 'course-html', true)
on conflict (id) do nothing;

drop policy if exists "workspace public read storage" on storage.objects;
create policy "workspace public read storage" on storage.objects
  for select
  using (bucket_id in ('note-images', 'materials', 'course-html'));

drop policy if exists "workspace owner write storage" on storage.objects;
create policy "workspace owner write storage" on storage.objects
  for all to authenticated
  using (bucket_id in ('note-images', 'materials', 'course-html') and public.is_owner())
  with check (bucket_id in ('note-images', 'materials', 'course-html') and public.is_owner());

-- ---------------------------------------------------------------------
-- 12. 站主邮箱（必改！）
--     这一行必须和你在 Supabase Auth 里创建的用户邮箱一致。
-- ---------------------------------------------------------------------
insert into public.app_owners (email, note)
values ('OWNER_EMAIL_HERE', 'owner')
on conflict (email) do nothing;

