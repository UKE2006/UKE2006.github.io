/**
 * 能力图纯函数自测
 * 用法：node tools/test-ability.mjs
 */

import {
  ABILITY_INITIAL_RATING,
  ABILITY_DIMENSIONS,
  ABILITY_K,
  ABILITY_OVERALL_K,
  CONTEST_LEVEL_THRESHOLDS,
  FAILED_WEIGHT,
  SOLVED_WEIGHT,
  UNATTEMPTED_WEIGHT,
  abilityRatingTier,
  buildPerformanceField,
  computeAbilityHistory,
  computePerformanceFromCells,
  formatAbilityDate,
  inferContestLevel,
  wrongPenaltyPerAttempt,
  parseAbilityFile,
  summarizeAbilityFile,
  vpTimestampOf
} from '../src/lib/ability.ts';

let pass = 0;
let fail = 0;
const check = (name, ok, detail = '') => {
  if (ok) {
    pass += 1;
    console.log('PASS  ' + name);
  } else {
    fail += 1;
    console.log('FAIL  ' + name + (detail ? '  ' + detail : ''));
  }
};

const meta = {
  version: 1,
  difficultyScale: 'cf-800-3500',
  problems: [
    { alias: 'A', title: '简单题', difficulty: 1500, dimensions: ['math'], confidence: 'high' },
    { alias: 'B', title: '难题', difficulty: 3000, dimensions: ['math'], confidence: 'medium' },
    { alias: 'C', title: '未开题', difficulty: 1200, dimensions: ['math'], confidence: 'high' },
    { alias: 'D', title: '图论题', difficulty: 1800, dimensions: ['graph'], confidence: 'high' }
  ]
};
const session = {
  app: 'VP Scoreboard Simulator',
  team: { name: '单人 VP', organization: 'SEU', members: ['我'] },
  submissions: [
    { problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 1800000 },
    { problem: 'A', accepted: false, pending: false, verdict: 'WA', contestTimeMs: 1200000 },
    { problem: 'B', accepted: false, pending: false, verdict: 'WA', contestTimeMs: 2400000 },
    { problem: 'B', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 3000000 },
    { problem: 'D', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 3600000 }
  ]
};
const file = parseAbilityFile(meta);
const summary = summarizeAbilityFile(file);
check('解析能力文件', file.problems.length === 4 && file.difficultyScale === 'cf-800-3500');
check('能力文件摘要', summary.problemCount === 4 && summary.dimensionCount === 2, JSON.stringify(summary));

const history = computeAbilityHistory([
  {
    recordId: 'r1',
    contestName: '测试赛 1',
    contestDate: '2026-01-01',
    createdAt: '2026-01-01T00:00:00Z',
    meta,
    session
  }
]);
check('生成一场能力快照', history.snapshots.length === 1, String(history.snapshots.length));
check(
  '挑战高难度题后数学能力提升',
  (history.current.math ?? 0) > ABILITY_INITIAL_RATING,
  String(history.current.math)
);
check('其他维度没有元数据则保持 1500', history.current.geometry === ABILITY_INITIAL_RATING);

// 未提交的题目：计入但权重更小
const withUnattempted = computeAbilityHistory([
  {
    recordId: 'r1',
    contestName: '含未开题',
    contestDate: '2026-01-01',
    createdAt: '2026-01-01T00:00:00Z',
    meta: {
      ...meta,
      problems: [
        { alias: 'A', title: 'A', difficulty: 1500, dimensions: ['math'] },
        { alias: 'C', title: '未开题', difficulty: 1200, dimensions: ['math'] }
      ]
    },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '单人 VP' },
      submissions: [{ problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }]
    }
  }
]);
const withoutUnattempted = computeAbilityHistory([
  {
    recordId: 'r1',
    contestName: '不含未开题',
    contestDate: '2026-01-01',
    createdAt: '2026-01-01T00:00:00Z',
    meta: {
      ...meta,
      problems: [{ alias: 'A', title: 'A', difficulty: 1500, dimensions: ['math'] }]
    },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '单人 VP' },
      submissions: [{ problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }]
    }
  }
]);
check(
  '未提交题目计入且降低表现',
  (withUnattempted.snapshots[0].deltas.math ?? 0) <
    (withoutUnattempted.snapshots[0].deltas.math ?? 0),
  JSON.stringify({
    with: withUnattempted.snapshots[0].deltas.math,
    without: withoutUnattempted.snapshots[0].deltas.math
  })
);

const wrongAttemptPenalty = computeAbilityHistory([
  {
    recordId: 'r1',
    contestName: '测试赛 1',
    contestDate: '2026-01-01',
    createdAt: '2026-01-01T00:00:00Z',
    meta: {
      ...meta,
      problems: [{ alias: 'A', title: 'A', difficulty: 1500, dimensions: ['math'] }]
    },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '单人 VP' },
      submissions: [
        { problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }
      ]
    }
  },
  {
    recordId: 'r2',
    contestName: '测试赛 2',
    contestDate: '2026-01-02',
    createdAt: '2026-01-02T00:00:00Z',
    meta: {
      ...meta,
      problems: [{ alias: 'A', title: 'A', difficulty: 1500, dimensions: ['math'] }]
    },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '单人 VP' },
      submissions: [
        { problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 },
        { problem: 'A', accepted: false, pending: false, verdict: 'WA', contestTimeMs: 100000 },
        { problem: 'A', accepted: false, pending: false, verdict: 'WA', contestTimeMs: 200000 },
        { problem: 'A', accepted: false, pending: false, verdict: 'WA', contestTimeMs: 300000 }
      ]
    }
  }
]);
check(
  '通过但错多次的题目表现更差',
  (wrongAttemptPenalty.snapshots[1].deltas.math ?? 0) <
    (wrongAttemptPenalty.snapshots[0].deltas.math ?? 0),
  JSON.stringify(wrongAttemptPenalty.snapshots.map((s) => s.deltas.math))
);

let parseError = '';
try {
  parseAbilityFile({ problems: [{ alias: 'A', difficulty: 1500, dimensions: ['unknown'] }] });
} catch (error) {
  parseError = error instanceof Error ? error.message : String(error);
}
check('拒绝未知维度', parseError.includes('未知维度'), parseError);

check('所有维度都有值', ABILITY_DIMENSIONS.every((dimension) => typeof history.current[dimension.id] === 'number'));

// 能力图时间必须取 VP 时间，而不是 srk 里的原比赛日期
const vpTime = '2026-03-04T12:00:00+08:00';
const vpAt = vpTimestampOf(
  { exportedAt: '2026-03-04T12:00:00+08:00', session: { firstStartedAt: new Date(vpTime).getTime() } },
  '2025-01-01T00:00:00Z'
);
const vpDateHistory = computeAbilityHistory([
  {
    recordId: 'date-r1',
    contestName: '原比赛在 2025 年',
    contestDate: '2025-01-01',
    createdAt: '2026-03-10T00:00:00Z',
    vpAt,
    meta: {
      version: 1,
      difficultyScale: 'cf-800-3500',
      problems: [{ alias: 'A', title: 'A', difficulty: 1500, dimensions: ['math'] }]
    },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '我' },
      submissions: [{ problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }]
    }
  }
]);
check('能力图横轴使用 VP 时间而不是比赛日期', vpDateHistory.snapshots[0].date !== '2025-01-01', vpDateHistory.snapshots[0].date);
check(
  '能力图日期按 VP 本地日期显示',
  vpDateHistory.snapshots[0].date === formatAbilityDate(vpTime),
  JSON.stringify({ got: vpDateHistory.snapshots[0].date, expected: formatAbilityDate(vpTime) })
);
check('vpTimestampOf 优先 session.firstStartedAt', new Date(vpTimestampOf({ exportedAt: '2026-03-04T12:00:00+08:00', session: { firstStartedAt: new Date(vpTime).getTime() } }, '2025-01-01T00:00:00Z')).toISOString() === new Date(vpTime).toISOString());

check(
  '能力值 CF 分段颜色',
  abilityRatingTier(3000) === 'legendary' &&
    abilityRatingTier(2400) === 'red' &&
    abilityRatingTier(2100) === 'orange' &&
    abilityRatingTier(1900) === 'violet' &&
    abilityRatingTier(1600) === 'blue' &&
    abilityRatingTier(1400) === 'cyan' &&
    abilityRatingTier(1200) === 'green' &&
    abilityRatingTier(1199) === 'gray',
  JSON.stringify([3000, 2400, 2100, 1900, 1600, 1400, 1200, 1199].map(abilityRatingTier))
);

// 总 Rating 独立按表现分更新，不取维度平均
const firstSnapshot = history.snapshots[0];
const dimensionAverage =
  ABILITY_DIMENSIONS.reduce((sum, dimension) => sum + firstSnapshot.dimensions[dimension.id], 0) /
  ABILITY_DIMENSIONS.length;
check('每场生成表现分', typeof firstSnapshot.performance === 'number' && firstSnapshot.performance > 0, String(firstSnapshot.performance));
check(
  '总 Rating 不取 13 维平均',
  Math.abs(firstSnapshot.overall - dimensionAverage) > 0.01,
  JSON.stringify({ overall: firstSnapshot.overall, dimensionAverage })
);
check(
  '总 Rating 按表现分和 K 更新',
  Math.abs(
    firstSnapshot.overall -
      (ABILITY_INITIAL_RATING + (ABILITY_OVERALL_K * (firstSnapshot.performance - ABILITY_INITIAL_RATING)) / 400)
  ) < 0.2,
  JSON.stringify({ overall: firstSnapshot.overall, performance: firstSnapshot.performance })
);

// 同样题目，全过 vs 全失败：表现分必须更高
function oneContestHistory(problems, submissions) {
  return computeAbilityHistory([
    {
      recordId: 'perf',
      contestName: '表现分测试',
      contestDate: '2025-01-01',
      createdAt: '2026-03-10T00:00:00Z',
      meta: { version: 1, difficultyScale: 'cf-800-3500', problems },
      session: { app: 'VP Scoreboard Simulator', team: { name: '我' }, submissions }
    }
  ]);
}
const solvedPerformance = oneContestHistory(
  [{ alias: 'A', title: 'A', difficulty: 1500, dimensions: ['math'] }],
  [{ problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }]
).snapshots[0].performance;
const failedPerformance = oneContestHistory(
  [{ alias: 'A', title: 'A', difficulty: 1500, dimensions: ['math'] }],
  [{ problem: 'A', accepted: false, pending: false, verdict: 'WA', contestTimeMs: 600000 }]
).snapshots[0].performance;
check('通过题目的表现分高于未通过', solvedPerformance > failedPerformance, JSON.stringify({ solvedPerformance, failedPerformance }));

check('总 Rating 与单项使用同一个 K', ABILITY_OVERALL_K === ABILITY_K, JSON.stringify({ ABILITY_OVERALL_K, ABILITY_K }));
check(
  '所有题目权重为 1',
  UNATTEMPTED_WEIGHT === 1 && FAILED_WEIGHT === 1 && SOLVED_WEIGHT === 1,
  JSON.stringify({ UNATTEMPTED_WEIGHT, FAILED_WEIGHT, SOLVED_WEIGHT })
);

// 高表现不再被单场上限截断
const noCapHistory = computeAbilityHistory([
  {
    recordId: 'nocap',
    contestName: '上限测试',
    contestDate: null,
    createdAt: '2026-03-10T00:00:00Z',
    meta: {
      version: 1,
      difficultyScale: 'cf-800-3500',
      problems: [{ alias: 'A', title: 'A', difficulty: 5000, dimensions: ['math'] }]
    },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '我' },
      submissions: [{ problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }]
    }
  }
]);
check(
  '总 Rating 不设单场上限',
  (noCapHistory.snapshots[0]?.overall ?? 0) > 2000,
  JSON.stringify(noCapHistory.snapshots[0]?.overall)
);

check(
  '比赛等级识别',
  inferContestLevel('2026 四川省大学生程序设计竞赛') === 'provincial' &&
    inferContestLevel('2026 ICPC 邀请赛') === 'invitational' &&
    inferContestLevel('2026 ICPC 区域赛沈阳站') === 'regional' &&
    inferContestLevel('2026 ICPC World Finals') === 'final' &&
    inferContestLevel('2026 CCPC 女生专场') === 'other' &&
    inferContestLevel('第十二届中国大学生程序设计竞赛（乐山）') === 'regional',
  JSON.stringify([
    inferContestLevel('2026 四川省大学生程序设计竞赛'),
    inferContestLevel('2026 ICPC 邀请赛'),
    inferContestLevel('2026 ICPC 区域赛沈阳站'),
    inferContestLevel('2026 ICPC World Finals'),
    inferContestLevel('2026 CCPC 女生专场'),
    inferContestLevel('第十二届中国大学生程序设计竞赛（乐山）')
  ])
);
check(
  '等级保护阈值',
  CONTEST_LEVEL_THRESHOLDS.provincial === 2200 &&
    CONTEST_LEVEL_THRESHOLDS.invitational === 2400 &&
    CONTEST_LEVEL_THRESHOLDS.regional === 3200 &&
    CONTEST_LEVEL_THRESHOLDS.final === null,
  JSON.stringify(CONTEST_LEVEL_THRESHOLDS)
);

const protectedHistory = computeAbilityHistory([
  {
    recordId: 'high-1',
    contestName: '热身赛',
    contestDate: null,
    createdAt: '2026-03-01T00:00:00Z',
    meta: { version: 1, problems: [{ alias: 'A', title: 'A', difficulty: 5000, dimensions: ['math'] }] },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '我' },
      submissions: [{ problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }]
    }
  },
  {
    recordId: 'provincial-protected',
    contestName: '2026 四川省大学生程序设计竞赛',
    contestDate: null,
    createdAt: '2026-03-02T00:00:00Z',
    meta: { version: 1, problems: [{ alias: 'A', title: 'A', difficulty: 5000, dimensions: ['math'] }] },
    session: {
      app: 'VP Scoreboard Simulator',
      team: { name: '我' },
      submissions: [{ problem: 'A', accepted: true, pending: false, verdict: 'AC', contestTimeMs: 600000 }]
    }
  }
]);
check(
  '省赛达到保护条件时总 Rating 不变',
  protectedHistory.snapshots[1]?.protectedByLevel === true &&
    protectedHistory.snapshots[1]?.overall === protectedHistory.snapshots[0]?.overall,
  JSON.stringify(protectedHistory.snapshots.map((snapshot) => ({ level: snapshot.level, overall: snapshot.overall, protected: snapshot.protectedByLevel, performance: snapshot.performance })))
);

// 表现分逐题贡献：同题量下，用时更长 / 尝试失败次数更多应该更低
const perfMeta = parseAbilityFile({
  version: 1,
  problems: [
    { alias: 'A', title: 'A', difficulty: 1600, dimensions: ['math'] },
    { alias: 'B', title: 'B', difficulty: 1800, dimensions: ['math'] }
  ]
});
const fastPerf = computePerformanceFromCells(
  perfMeta,
  new Map([
    ['A', { solved: true, tries: 1, timeSeconds: 600 }],
    ['B', { solved: true, tries: 1, timeSeconds: 1200 }]
  ])
);
const slowPerf = computePerformanceFromCells(
  perfMeta,
  new Map([
    ['A', { solved: true, tries: 1, timeSeconds: 8000 }],
    ['B', { solved: true, tries: 1, timeSeconds: 16000 }]
  ])
);
check('同题量下用时更长表现分更低', fastPerf > slowPerf, JSON.stringify({ fastPerf, slowPerf }));

const cleanFailedPerf = computePerformanceFromCells(
  perfMeta,
  new Map([['A', { solved: true, tries: 1, timeSeconds: 600 }]])
);
const attemptedFailedPerf = computePerformanceFromCells(
  perfMeta,
  new Map([
    ['A', { solved: true, tries: 1, timeSeconds: 600 }],
    ['B', { solved: false, tries: 5, timeSeconds: null }]
  ])
);
check('尝试未过不产生额外负贡献', attemptedFailedPerf === cleanFailedPerf, JSON.stringify({ cleanFailedPerf, attemptedFailedPerf }));
check(
  '错提交惩罚从简单 0.1 到困难 0.02',
  Math.abs(wrongPenaltyPerAttempt(800) - 0.1) < 1e-9 &&
    Math.abs(wrongPenaltyPerAttempt(3500) - 0.02) < 1e-9 &&
    wrongPenaltyPerAttempt(2000) > wrongPenaltyPerAttempt(3000),
  JSON.stringify([wrongPenaltyPerAttempt(800), wrongPenaltyPerAttempt(2000), wrongPenaltyPerAttempt(3000), wrongPenaltyPerAttempt(3500)])
);

// 场均基准：同题正式 AC 队伍的平均用时 / 平均错题次数
const fieldMeta = parseAbilityFile({
  version: 1,
  problems: [{ alias: 'A', title: 'A', difficulty: 1600, dimensions: ['math'] }]
});
const field = buildPerformanceField(
  [{ alias: 'A' }],
  [
    { official: true, cells: [{ solved: true, tries: 2, timeSeconds: 1000 }] },
    { official: true, cells: [{ solved: true, tries: 1, timeSeconds: 2000 }] }
  ]
);
const fastFieldPerf = computePerformanceFromCells(
  fieldMeta,
  new Map([['A', { solved: true, tries: 1, timeSeconds: 500 }]]),
  field
);
const slowFieldPerf = computePerformanceFromCells(
  fieldMeta,
  new Map([['A', { solved: true, tries: 1, timeSeconds: 2500 }]]),
  field
);
check('低于同题平均用时表现分更高', fastFieldPerf > slowFieldPerf, JSON.stringify({ fastFieldPerf, slowFieldPerf }));

const cleanFieldPerf = computePerformanceFromCells(
  fieldMeta,
  new Map([['A', { solved: true, tries: 1, timeSeconds: 1000 }]]),
  field
);
const messyFieldPerf = computePerformanceFromCells(
  fieldMeta,
  new Map([['A', { solved: true, tries: 5, timeSeconds: 1000 }]]),
  field
);
check('高于同题平均错题次数表现分更低', cleanFieldPerf > messyFieldPerf, JSON.stringify({ cleanFieldPerf, messyFieldPerf }));

console.log(`\n===== 能力图逻辑：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail ? 1 : 0);
