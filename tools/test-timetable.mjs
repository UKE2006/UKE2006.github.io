/**
 * 课表纯函数自测
 * 用法：node tools/test-timetable.mjs
 * （需要 Node 22.6+ 的类型擦除；如果报 .ts 扩展名错误，用 node --experimental-strip-types）
 */

import {
  addDays,
  blocksForDate,
  blocksForWeek,
  effectiveRoom,
  findCurrentSemester,
  formatWeekRange,
  isSlotActiveInWeek,
  layoutDayBlocks,
  parseDateOnly,
  semesterTotalWeeks,
  semesterWeekForDate,
  toDateOnly,
  weekDates,
  weekStartDate
} from '../src/lib/timetable.ts';

let pass = 0;
let fail = 0;

function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log('PASS  ' + name);
  } else {
    fail += 1;
    console.log('FAIL  ' + name + (detail ? '  ' + detail : ''));
  }
}

const semester = {
  id: 's1',
  name: '2026 秋',
  start_date: '2026-09-07',
  end_date: '2027-01-10',
  created_at: '',
  updated_at: ''
};

const courseA = {
  id: 'c1',
  semester_id: 's1',
  name: '操作系统',
  classroom: '二教 101',
  credits: 3,
  course_type: 'required',
  description: '',
  self_study_html_path: null,
  self_study_html_name: null,
  sort_order: 0,
  created_at: '',
  updated_at: ''
};

const courseB = {
  ...courseA,
  id: 'c2',
  name: '数据库',
  classroom: '',
  course_type: 'limited_elective'
};

const slotA = {
  id: 'slotA',
  course_id: 'c1',
  weekday: 1,
  start_period: 1,
  end_period: 2,
  week_type: 'all',
  week_from: 1,
  week_to: 16,
  room: '',
  note: '',
  created_at: ''
};

const slotB = {
  id: 'slotB',
  course_id: 'c2',
  weekday: 3,
  start_period: 3,
  end_period: 4,
  week_type: 'odd',
  week_from: 2,
  week_to: 15,
  room: '三教 202',
  note: '',
  created_at: ''
};

const bundles = [
  { course: courseA, slots: [slotA] },
  { course: courseB, slots: [slotB] }
];

console.log('=== 周次计算 ===');
check('学期总周数（2026-09-07 ~ 2027-01-10 = 18 周）', semesterTotalWeeks(semester) === 18, String(semesterTotalWeeks(semester)));
check('开学第一天是第 1 周', semesterWeekForDate(semester, parseDateOnly('2026-09-07')) === 1);
check('第 2 周周一', semesterWeekForDate(semester, parseDateOnly('2026-09-14')) === 2);
check('学期开始前一天不在学期内', semesterWeekForDate(semester, parseDateOnly('2026-09-06')) === 0);
check('学期结束后不在学期内', semesterWeekForDate(semester, parseDateOnly('2027-01-11')) === 0);
check('第 1 周周一日期正确', toDateOnly(weekStartDate(semester, 1)) === '2026-09-07');
check('第 6 周共 7 天且周日是 10-18', toDateOnly(weekDates(semester, 6)[6]) === '2026-10-18');

console.log('\n=== 单双周与教室 ===');
check('第 3 周单周课程生效', isSlotActiveInWeek(slotB, 3));
check('第 4 周双周课程不生效', !isSlotActiveInWeek(slotB, 4));
check('第 1 周不在 2-15 周范围', !isSlotActiveInWeek(slotB, 1));
check('课程默认教室生效', effectiveRoom(courseA, slotA, [slotA]) === '二教 101');
check('只有第一个时段填了教室时默认使用它', effectiveRoom(courseB, slotB, [slotB]) === '三教 202');

console.log('\n=== 基础课表 ===');
const week2Monday = parseDateOnly('2026-09-14');
const mondayBlocks = blocksForDate(bundles, [], semester, week2Monday);
check('周一第 1-2 节有操作系统', mondayBlocks.some((b) => b.course.id === 'c1' && b.startPeriod === 1 && b.endPeriod === 2));
const week2Wednesday = parseDateOnly('2026-09-16');
const wednesdayBlocks = blocksForDate(bundles, [], semester, week2Wednesday);
check('第 2 周双周没有数据库课', !wednesdayBlocks.some((b) => b.course.id === 'c2'));
const week3Wednesday = parseDateOnly('2026-09-23');
const week3Blocks = blocksForDate(bundles, [], semester, week3Wednesday);
check('第 3 周单周有数据库课', week3Blocks.some((b) => b.course.id === 'c2'));
check('一周课表包含两门课', blocksForWeek(bundles, [], semester, 3).length === 2);

console.log('\n=== 调课 / 补课 / 停课 ===');
const cancelDate = '2026-09-14';
const cancel = {
  id: 'a1', semester_id: 's1', course_id: 'c1', kind: 'cancel',
  source_date: cancelDate, source_start_period: 1, source_end_period: 2,
  target_date: null, target_start_period: null, target_end_period: null,
  room: '', note: '', created_at: '', updated_at: ''
};
const afterCancel = blocksForDate(bundles, [cancel], semester, parseDateOnly(cancelDate));
check('停课后当天没有该课', !afterCancel.some((b) => b.course.id === 'c1'));

const move = {
  ...cancel,
  id: 'a2',
  kind: 'move',
  source_date: '2026-09-21',
  target_date: '2026-09-22',
  target_start_period: 5,
  target_end_period: 6,
  room: '实验楼 305'
};
const afterMoveSource = blocksForDate(bundles, [move], semester, parseDateOnly('2026-09-21'));
const afterMoveTarget = blocksForDate(bundles, [move], semester, parseDateOnly('2026-09-22'));
check('调课后原日期没有该课', !afterMoveSource.some((b) => b.course.id === 'c1'));
check('调课后新日期出现该课且使用新教室', afterMoveTarget.some((b) => b.course.id === 'c1' && b.startPeriod === 5 && b.room === '实验楼 305'));

const makeup = {
  ...cancel,
  id: 'a3',
  kind: 'makeup',
  source_date: null,
  source_start_period: null,
  source_end_period: null,
  target_date: '2026-09-19',
  target_start_period: 7,
  target_end_period: 8
};
const afterMakeup = blocksForDate(bundles, [makeup], semester, parseDateOnly('2026-09-19'));
check('补课日期出现该课', afterMakeup.some((b) => b.course.id === 'c1' && b.startPeriod === 7));

console.log('\n=== 重叠排布 ===');
const overlapping = [...mondayBlocks, { ...mondayBlocks[0], key: 'x2', startPeriod: 2, endPeriod: 3, course: courseB }];
const positioned = layoutDayBlocks(overlapping);
check('重叠课程分到不同 lane', positioned.some((b) => b.lane === 0) && positioned.some((b) => b.lane === 1));
check('lanes 数量为 2', positioned.every((b) => b.lanes === 2));

console.log('\n=== 当前学期 ===');
check('能找到当前学期（2026-11-28）', findCurrentSemester([semester], new Date(2026, 10, 28))?.id === 's1');
check('不在学期内返回 null', findCurrentSemester([semester], new Date(2026, 6, 1)) === null);

console.log('\n=== 周范围文案 ===');
check('第 6 周范围正确', formatWeekRange(semester, 6) === '10月12日 - 10月18日', formatWeekRange(semester, 6));

console.log(`\n===== 课表逻辑自测：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail > 0 ? 1 : 0);
