-- 阶段性目标（长期目标下的子任务）
-- 在 Supabase Dashboard → SQL Editor 中执行本文件一次即可。
-- 需要 public.goals、public.is_owner()、public.touch_updated_at() 已存在（主 schema 已包含）。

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

-- Supabase 默认不一定会给新建的表授权，显式补上
grant select on public.goal_milestones to anon, authenticated;
grant select, insert, update, delete on public.goal_milestones to authenticated;
