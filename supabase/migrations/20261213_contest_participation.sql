-- 比赛记录：选中已参加比赛的 srk 队伍
-- 未参加 / 已VP / 已参加 状态由 raw_session 和 selected_team_index 推导，无需额外状态列。
alter table public.vp_records
  add column if not exists selected_team_index integer;
