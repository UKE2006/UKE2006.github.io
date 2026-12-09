-- VP 能力图：可选的题目元数据（难度 + 13 个维度标签）
-- 纯新增可空列，不修改已有数据；没有这列数据时能力图自动为空。

alter table public.vp_records
  add column if not exists problem_meta jsonb;

comment on column public.vp_records.problem_meta is
  '可选的 .vp-ability.json 内容：每道题的 difficulty / dimensions / confidence';
