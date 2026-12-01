-- 常用链接板块
-- 在 Supabase Dashboard → SQL Editor 中执行本文件一次即可。
-- 纯新增表，不会修改已有表或已有数据。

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

-- 初始链接内容（已存在同 URL 时不会重复插入）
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

grant select on public.links to anon, authenticated;
grant select, insert, update, delete on public.links to authenticated;
