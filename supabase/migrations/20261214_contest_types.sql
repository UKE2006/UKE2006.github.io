-- 比赛类型扩展为 ICPC / CCPC / 邀请赛 / 省赛 / 女赛 / 校赛 / other
alter table public.vp_records
  drop constraint if exists vp_records_contest_type_check;

-- 按已有比赛名称做一次温和归类；无法判断的保留原值
update public.vp_records
set contest_type = case
  when contest_name ~ '女生|女赛|女子|女队' then '女赛'
  when contest_name ~ '邀请赛|invitational' then '邀请赛'
  when contest_name ~ '校赛|校内|校园' then '校赛'
  when contest_name ~ '大学生程序设计大赛' then '省赛'
  when contest_name ~ '省赛|省级|省大学生' then '省赛'
  when contest_name ~ 'CCPC|中国大学生程序设计竞赛' then 'CCPC'
  when contest_name ~ 'ICPC|国际大学生程序设计竞赛' then 'ICPC'
  else contest_type
end
where contest_type in ('ICPC', 'CCPC', 'other');

alter table public.vp_records
  add constraint vp_records_contest_type_check
  check (contest_type in ('ICPC', 'CCPC', '邀请赛', '省赛', '女赛', '校赛', 'other'));
