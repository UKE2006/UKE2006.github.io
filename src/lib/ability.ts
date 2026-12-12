/**
 * VP 能力图：题目元数据解析 + 自建评分模型
 *
 * 规则（不是官方 XCPC Rating，只是类似的透明模型）：
 * - 13 个维度，初始 1500 分
 * - 题目难度使用 CF 式分数（建议 800-3500）
 * - 期望通过率：E = 1 / (1 + 10^((difficulty - ability)/400))
 * - 已通过：实际表现 1，但每错一次扣一点表现分
 * - 尝试但未通过：实际表现 0，权重 1
 * - 完全没提交：实际表现 0，权重 1（所有题目同等计入）
 * - 每场每个维度按题目权重计算平均 surprise，再乘 K；不设单场变化上限
 */

import { buildScoreboard, computeSessionStats } from './vp.ts';

export const ABILITY_DIMENSIONS = [
  { id: 'geometry', label: '计算几何' },
  { id: 'thinking_simulation', label: '思维与模拟' },
  { id: 'basics', label: '基础技巧' },
  { id: 'search', label: '搜索' },
  { id: 'data_structure', label: '数据结构' },
  { id: 'divide_conquer', label: '分治与离线' },
  { id: 'flow_matching', label: '网络流与匹配' },
  { id: 'string', label: '字符串' },
  { id: 'dp', label: '动态规划' },
  { id: 'randomized', label: '随机与近似' },
  { id: 'graph', label: '图论' },
  { id: 'probability_game', label: '概率与博弈' },
  { id: 'math', label: '数学' }
] as const;

export type AbilityDimensionId = (typeof ABILITY_DIMENSIONS)[number]['id'];

export type ContestLevel = 'provincial' | 'invitational' | 'regional' | 'final' | 'other';

export const CONTEST_LEVEL_LABELS: Record<ContestLevel, string> = {
  provincial: '省赛',
  invitational: '邀请赛',
  regional: '区域赛',
  final: 'Final',
  other: '其他'
};

/** 总 Rating 保护阈值；null 表示不保护 */
export const CONTEST_LEVEL_THRESHOLDS: Record<ContestLevel, number | null> = {
  provincial: 2200,
  invitational: 2400,
  regional: 3200,
  final: null,
  other: null
};

const DIMENSION_IDS = new Set<string>(ABILITY_DIMENSIONS.map((dimension) => dimension.id));

export const ABILITY_INITIAL_RATING = 1500;
export const ABILITY_K = 120;
/** 总 Rating 与单项使用同一个 K */
export const ABILITY_OVERALL_K = ABILITY_K;
/** 表现分反推时的搜索范围，仅用于计算表现分，不是总 Rating 的上限 */
const PERFORMANCE_MIN = 400;
const PERFORMANCE_MAX = 4500;

/** 题目结果权重 */
export const SOLVED_WEIGHT = 1;
export const FAILED_WEIGHT = 1;
export const UNATTEMPTED_WEIGHT = 1;

/** 表现分里单题质量的时间惩罚参数：按本场总时长归一化，多做题不会因总罚时变高而被额外惩罚 */
const DEFAULT_CONTEST_SECONDS = 5 * 60 * 60;
const MAX_TIME_PENALTY = 0.12;
const TIME_HARDNESS_REDUCTION = 0.35;
const EASIEST_DIFFICULTY = 800;
const HARDEST_DIFFICULTY = 3500;
const EASIEST_WRONG_PENALTY = 0.1;
const HARDEST_WRONG_PENALTY = 0.02;
export const WRONG_ATTEMPT_PENALTY = 0.06;
export const MAX_WRONG_ATTEMPT_PENALTY = 0.4;

/** 难度越高，单题在表现分里的权重越大：1.0 → 2.5 */
const PERFORMANCE_WEIGHT_SLOPE = 1.5;
/** 低于同题平均时保留的基础惩罚比例 */
const BASE_RELATIVE_PENALTY = 0.04;
const TIME_PENALTY_WEIGHT = 0.12;
const WRONG_PENALTY_WEIGHT = 0.28;
const WRONG_DIFFICULTY_REDUCTION = 0.3;

/** 单次错提交惩罚：最简单 0.1 → 最难 0.02，按难度线性插值（无赛场平均数据时回退） */
export function wrongPenaltyPerAttempt(difficulty: number): number {
  const hardness = Math.max(
    0,
    Math.min(1, (difficulty - EASIEST_DIFFICULTY) / (HARDEST_DIFFICULTY - EASIEST_DIFFICULTY))
  );
  return EASIEST_WRONG_PENALTY + (HARDEST_WRONG_PENALTY - EASIEST_WRONG_PENALTY) * hardness;
}

export interface PerformanceField {
  /** 同一道题、所有正式 AC 队伍的平均用时（秒） */
  avgTime: Map<string, number>;
  /** 同一道题、所有正式 AC 队伍的平均错提交次数 */
  avgWrong: Map<string, number>;
}

interface PerformanceFieldRow {
  official: boolean;
  cells: Array<{ solved: boolean; tries: number; timeSeconds: number | null } | null | undefined>;
}

/** 从榜单统计每道题的正式队伍平均用时 / 平均错题次数 */
export function buildPerformanceField(
  problems: ReadonlyArray<{ alias: string }>,
  rows: ReadonlyArray<PerformanceFieldRow>
): PerformanceField {
  const avgTime = new Map<string, number>();
  const avgWrong = new Map<string, number>();

  problems.forEach((problem, index) => {
    let timeSum = 0;
    let timeCount = 0;
    let wrongSum = 0;
    let wrongCount = 0;
    for (const row of rows) {
      if (!row.official) continue;
      const cell = row.cells[index];
      if (!cell?.solved) continue;
      if (cell.timeSeconds != null && cell.timeSeconds > 0) {
        timeSum += cell.timeSeconds;
        timeCount += 1;
      }
      wrongSum += Math.max(0, cell.tries - 1);
      wrongCount += 1;
    }
    if (timeCount > 0) avgTime.set(problem.alias, timeSum / timeCount);
    if (wrongCount > 0) avgWrong.set(problem.alias, wrongSum / wrongCount);
  });

  return { avgTime, avgWrong };
}

/** 从 raw_srk 计算场均数据；没有榜单时返回 null */
export function performanceFieldFromSrk(rawSrk: unknown): PerformanceField | null {
  if (rawSrk == null) return null;
  try {
    const board = buildScoreboard({
      raw_srk: rawSrk,
      raw_session: null,
      gold_line: null,
      silver_line: null,
      bronze_line: null
    });
    if (!board) return null;
    return buildPerformanceField(board.problems, board.rows);
  } catch {
    return null;
  }
}

function performanceProblemWeight(difficulty: number): number {
  const hardness = Math.max(
    0,
    Math.min(1, (difficulty - EASIEST_DIFFICULTY) / (HARDEST_DIFFICULTY - EASIEST_DIFFICULTY))
  );
  return 1 + PERFORMANCE_WEIGHT_SLOPE * hardness;
}

function relativePenalty(ratio: number): number {
  return Math.max(BASE_RELATIVE_PENALTY * ratio, ratio - 1);
}

export const DIFFICULTY_MIN = 400;
export const DIFFICULTY_MAX = 5000;

export interface AbilityProblemMeta {
  alias: string;
  title: string;
  difficulty: number;
  dimensions: AbilityDimensionId[];
  confidence?: string;
  note?: string;
}

export interface AbilityFile {
  version: number;
  difficultyScale: string;
  contest?: {
    name?: string;
    date?: string;
    level?: ContestLevel;
  };
  problems: AbilityProblemMeta[];
  raw: unknown;
}

export interface AbilityContestInput {
  recordId: string;
  contestName: string;
  contestDate: string | null;
  createdAt: string;
  /** VP 实际时间（优先进 session.firstStartedAt / exportedAt）；用于能力图排序和横轴 */
  vpAt?: string;
  meta: unknown;
  session: unknown;
  /** 可选：原始 srk，用于计算同题正式队伍平均用时/错题次数 */
  rawSrk?: unknown;
}

export interface AbilitySnapshot {
  recordId: string;
  contestName: string;
  date: string;
  /** 比赛等级：省赛/邀请赛/区域赛/Final/其他 */
  level: ContestLevel;
  dimensions: Record<AbilityDimensionId, number>;
  /** 独立总 Rating：由本场表现分更新，不再取 13 维平均 */
  overall: number;
  /** 本场表现分（rating 刻度），由全部题目难度 + 实际结果反推 */
  performance: number;
  /** 是否触发等级保护（总 Rating 不变） */
  protectedByLevel: boolean;
  deltas: Partial<Record<AbilityDimensionId, number>>;
  solved: number;
  attempted: number;
}

export interface AbilityHistory {
  snapshots: AbilitySnapshot[];
  current: Record<AbilityDimensionId, number>;
  currentOverall: number;
  latestDeltas: Partial<Record<AbilityDimensionId, number>>;
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

/** 能力图使用的日期：按浏览器本地时区显示，避免 UTC 跨日 */
export function formatAbilityDate(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return typeof value === 'string' ? value.slice(0, 10) : '';
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 从 vp-session 中找 VP 实际时间：
 * 优先 session.firstStartedAt（开始 VP 的时间），其次 exportedAt / session.updatedAt，最后用记录创建时间。
 * 不读取 srk 的比赛日期——能力图横轴要的是“什么时候打的 VP”，不是原比赛日期。
 */
export function vpTimestampOf(session: unknown, fallbackIso: string): string {
  const raw = asObject(session);
  const sessionData = asObject(raw.session);
  const started = asNumber(sessionData.firstStartedAt);
  if (started != null && started > 0) {
    const date = new Date(started);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  const candidates = [raw.exportedAt, sessionData.exportedAt, sessionData.updatedAt];
  for (const candidate of candidates) {
    const value = asString(candidate);
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  const fallback = new Date(fallbackIso);
  return Number.isNaN(fallback.getTime()) ? fallbackIso : fallback.toISOString();
}

export function dimensionLabel(id: AbilityDimensionId): string {
  return ABILITY_DIMENSIONS.find((dimension) => dimension.id === id)?.label ?? id;
}

export function difficultyLabel(difficulty: number): string {
  return String(Math.round(difficulty));
}

export type AbilityRatingTier =
  | 'legendary'
  | 'red'
  | 'orange'
  | 'violet'
  | 'blue'
  | 'cyan'
  | 'green'
  | 'gray';

/** 能力值分段颜色：参考 CF 的段位色，3000+ 用黑红渐变 */
export function abilityRatingTier(value: number): AbilityRatingTier {
  if (value >= 3000) return 'legendary';
  if (value >= 2400) return 'red';
  if (value >= 2100) return 'orange';
  if (value >= 1900) return 'violet';
  if (value >= 1600) return 'blue';
  if (value >= 1400) return 'cyan';
  if (value >= 1200) return 'green';
  return 'gray';
}

export function abilityRatingClass(value: number): string {
  return `rating-text is-cf-${abilityRatingTier(value)}`;
}

export function normalizeContestLevel(value: unknown): ContestLevel | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  const aliases: Record<string, ContestLevel> = {
    provincial: 'provincial',
    province: 'provincial',
    '省赛': 'provincial',
    省级: 'provincial',
    invitational: 'invitational',
    invitation: 'invitational',
    '邀请赛': 'invitational',
    regional: 'regional',
    region: 'regional',
    '区域赛': 'regional',
    final: 'final',
    finals: 'final',
    总决赛: 'final',
    决赛: 'final',
    other: 'other',
    其他: 'other',
    无: 'other'
  };
  return aliases[normalized];
}

/** 从比赛名推断等级；能力文件的 contest.level 优先 */
export function inferContestLevel(contestName: string): ContestLevel {
  const name = contestName.trim().toLowerCase();
  if (/final|总决赛|决赛/.test(name)) return 'final';
  if (/邀请赛|invitational/.test(name)) return 'invitational';
  if (/区域赛|regional/.test(name)) return 'regional';
  if (/女生|女赛|girls?/.test(name)) return 'other';
  if (/省赛|省级|省大学生|大学生程序设计大赛|自治区/.test(name)) return 'provincial';
  // 没有明确等级但属于 ICPC/CCPC 系列时，默认按区域赛处理
  if (/icpc|ccpc|中国大学生程序设计竞赛|国际大学生程序设计竞赛/.test(name)) return 'regional';
  return 'other';
}

export function contestLevelOf(meta: AbilityFile | null, contestName: string): ContestLevel {
  return meta?.contest?.level ?? inferContestLevel(contestName);
}

export function contestLevelLabel(level: ContestLevel): string {
  return CONTEST_LEVEL_LABELS[level];
}

/** 单条 VP 记录的表现分；没有能力元数据/提交记录时返回 null */
export function computeRecordPerformance(
  meta: unknown,
  session: unknown,
  field: PerformanceField | null = null
): number | null {
  if (meta == null || session == null) return null;
  try {
    const file = parseAbilityFile(meta);
    const stats = computeSessionStats(session);
    if (stats.cellsByAlias.size === 0) return null;
    return round(computePerformanceRating(file, stats, field));
  } catch {
    return null;
  }
}

/** 解析并校验 .vp-ability.json 文件；失败时给出可读错误 */
export function parseAbilityFile(raw: unknown): AbilityFile {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('不是有效的 .vp-ability.json 文件（顶层不是对象）');
  }
  const object = raw as Record<string, unknown>;
  const problemsRaw = Array.isArray(object.problems) ? object.problems : null;
  if (!problemsRaw || problemsRaw.length === 0) {
    throw new Error('能力文件缺少 problems 数组');
  }

  const seenAliases = new Set<string>();
  const problems: AbilityProblemMeta[] = problemsRaw.map((item, index) => {
    const problem = asObject(item);
    const alias = asString(problem.alias).trim();
    if (!alias) throw new Error(`第 ${index + 1} 题缺少 alias`);
    if (seenAliases.has(alias)) throw new Error(`题目 alias「${alias}」重复`);
    seenAliases.add(alias);

    const difficulty = asNumber(problem.difficulty);
    if (difficulty == null || difficulty < DIFFICULTY_MIN || difficulty > DIFFICULTY_MAX) {
      throw new Error(`题目 ${alias} 的 difficulty 需要在 ${DIFFICULTY_MIN}-${DIFFICULTY_MAX} 之间`);
    }

    const dimensionsRaw = Array.isArray(problem.dimensions) ? problem.dimensions : [];
    const dimensions: AbilityDimensionId[] = [];
    for (const dimension of dimensionsRaw) {
      const id = asString(dimension);
      if (!DIMENSION_IDS.has(id)) throw new Error(`题目 ${alias} 有未知维度「${id}」`);
      if (!dimensions.includes(id as AbilityDimensionId)) dimensions.push(id as AbilityDimensionId);
    }
    if (dimensions.length === 0) throw new Error(`题目 ${alias} 至少需要一个能力维度`);

    return {
      alias,
      title: asString(problem.title) || alias,
      difficulty,
      dimensions,
      confidence: asString(problem.confidence) || undefined,
      note: asString(problem.note) || undefined
    };
  });

  const contest = asObject(object.contest);
  return {
    version: asNumber(object.version) ?? 1,
    difficultyScale: asString(object.difficultyScale) || 'cf-800-3500',
    contest: {
      name: asString(contest.name) || undefined,
      date: asString(contest.date) || undefined,
      level: normalizeContestLevel(contest.level)
    },
    problems,
    raw
  };
}

export interface AbilityFileSummary {
  problemCount: number;
  dimensionCount: number;
  lowConfidenceCount: number;
}

export function summarizeAbilityFile(file: AbilityFile): AbilityFileSummary {
  return {
    problemCount: file.problems.length,
    dimensionCount: new Set(file.problems.flatMap((problem) => problem.dimensions)).size,
    lowConfidenceCount: file.problems.filter((problem) => problem.confidence === 'low').length
  };
}

function emptyDimensions(): Record<AbilityDimensionId, number> {
  return Object.fromEntries(
    ABILITY_DIMENSIONS.map((dimension) => [dimension.id, ABILITY_INITIAL_RATING])
  ) as Record<AbilityDimensionId, number>;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function outcomeFor(cell: { solved: boolean; tries: number } | undefined): {
  actual: number;
  weight: number;
} {
  if (!cell) return { actual: 0, weight: UNATTEMPTED_WEIGHT };
  if (cell.solved) {
    const failures = Math.max(0, cell.tries - 1);
    return {
      actual: Math.max(0.6, 1 - Math.min(MAX_WRONG_ATTEMPT_PENALTY, failures * WRONG_ATTEMPT_PENALTY)),
      weight: SOLVED_WEIGHT
    };
  }
  return { actual: 0, weight: FAILED_WEIGHT };
}

/** 表现分专用的单题质量：难题错题惩罚更小，并相对同题平均水平计算用时/错题惩罚 */
function performanceOutcomeFor(
  cell: { solved: boolean; tries: number; timeSeconds?: number | null } | undefined,
  difficulty: number,
  field: PerformanceField | null,
  alias: string
): number {
  if (!cell || !cell.solved) return 0;

  const hardness = Math.max(
    0,
    Math.min(1, (difficulty - EASIEST_DIFFICULTY) / (HARDEST_DIFFICULTY - EASIEST_DIFFICULTY))
  );

  if (field) {
    const avgTime = field.avgTime.get(alias);
    const avgWrong = field.avgWrong.get(alias);
    const wrongCount = Math.max(0, cell.tries - 1);

    const timeRatio =
      avgTime && avgTime > 0 && cell.timeSeconds != null ? cell.timeSeconds / avgTime : 1;
    const wrongRatio =
      avgWrong == null
        ? 1
        : avgWrong > 0
          ? wrongCount / avgWrong
          : wrongCount > 0
            ? wrongCount + 1
            : 1;

    const timePenalty = TIME_PENALTY_WEIGHT * relativePenalty(timeRatio);
    const wrongPenalty =
      WRONG_PENALTY_WEIGHT *
      relativePenalty(wrongRatio) *
      (1 - WRONG_DIFFICULTY_REDUCTION * hardness);

    return Math.max(0.4, 1 - timePenalty - wrongPenalty);
  }

  // 没有榜单场均数据时回退到固定难度惩罚
  const failures = Math.max(0, cell.tries - 1);
  const wrongUnit = wrongPenaltyPerAttempt(difficulty);
  const wrongPenalty = Math.min(MAX_WRONG_ATTEMPT_PENALTY, failures * wrongUnit);
  const timeSeconds = cell.timeSeconds ?? 0;
  const timeRatio = Math.max(0, Math.min(1, timeSeconds / DEFAULT_CONTEST_SECONDS));
  const timePenalty = MAX_TIME_PENALTY * timeRatio * (1 - TIME_HARDNESS_REDUCTION * hardness);

  return Math.max(0.4, 1 - wrongPenalty - timePenalty);
}

/**
 * 本场表现分：把全部题目（所有维度只算一次）按结果加权，
 * 反推一个 rating 刻度，使得在该分下对这些难度的期望得分刚好等于实际得分。
 */
export function computePerformanceFromCells(
  meta: AbilityFile,
  cells: ReadonlyMap<string, { solved: boolean; tries: number; timeSeconds?: number | null }>,
  field: PerformanceField | null = null
): number {
  const samples: { difficulty: number; weight: number; actual: number }[] = [];
  let weightSum = 0;
  let actualSum = 0;

  for (const problem of meta.problems) {
    const cell = cells.get(problem.alias);
    const weight = performanceProblemWeight(problem.difficulty);
    const actual = performanceOutcomeFor(cell, problem.difficulty, field, problem.alias);
    samples.push({ difficulty: problem.difficulty, weight, actual });
    weightSum += weight;
    actualSum += weight * actual;
  }
  if (weightSum <= 0) return ABILITY_INITIAL_RATING;

  const achieved = actualSum / weightSum;
  const expectedAt = (rating: number) =>
    samples.reduce(
      (sum, sample) =>
        sum + sample.weight / (1 + Math.pow(10, (sample.difficulty - rating) / 400)),
      0
    ) / weightSum;

  if (achieved <= expectedAt(PERFORMANCE_MIN)) return PERFORMANCE_MIN;
  if (achieved >= expectedAt(PERFORMANCE_MAX)) return PERFORMANCE_MAX;

  let low = PERFORMANCE_MIN;
  let high = PERFORMANCE_MAX;
  for (let iteration = 0; iteration < 60; iteration += 1) {
    const middle = (low + high) / 2;
    if (expectedAt(middle) < achieved) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

function computePerformanceRating(
  meta: AbilityFile,
  stats: ReturnType<typeof computeSessionStats>,
  field: PerformanceField | null = null
): number {
  return computePerformanceFromCells(meta, stats.cellsByAlias, field);
}

/** 按时间顺序重放带能力元数据的比赛，得到每场快照和当前能力 */
export function computeAbilityHistory(records: AbilityContestInput[]): AbilityHistory {
  const current = emptyDimensions();
  let overallRating = ABILITY_INITIAL_RATING;
  const snapshots: AbilitySnapshot[] = [];
  const sorted = [...records].sort((a, b) => {
    const dateA = a.vpAt || a.createdAt;
    const dateB = b.vpAt || b.createdAt;
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    return a.createdAt.localeCompare(b.createdAt);
  });

  for (const record of sorted) {
    let meta: AbilityFile;
    try {
      meta = parseAbilityFile(record.meta);
    } catch {
      continue;
    }
    const stats = computeSessionStats(record.session);
    const deltas: Partial<Record<AbilityDimensionId, number>> = {};
    const next = { ...current };
    let hasAttempt = false;

    for (const dimension of ABILITY_DIMENSIONS) {
      let surpriseSum = 0;
      let weightSum = 0;

      for (const problem of meta.problems) {
        if (!problem.dimensions.includes(dimension.id)) continue;
        const cell = stats.cellsByAlias.get(problem.alias);
        const { actual, weight } = outcomeFor(cell);
        if (cell) hasAttempt = true;

        const expected =
          1 / (1 + Math.pow(10, (problem.difficulty - current[dimension.id]) / 400));
        surpriseSum += weight * (actual - expected);
        weightSum += weight;
      }

      if (weightSum > 0) {
        const rawDelta = (ABILITY_K * surpriseSum) / weightSum;
        next[dimension.id] = current[dimension.id] + rawDelta;
        deltas[dimension.id] = round(next[dimension.id] - current[dimension.id]);
      }
    }

    if (!hasAttempt) continue;

    const performance = round(
      computePerformanceRating(
        meta,
        stats,
        record.rawSrk != null ? performanceFieldFromSrk(record.rawSrk) : null
      )
    );
    const level = contestLevelOf(meta, record.contestName);
    const threshold = CONTEST_LEVEL_THRESHOLDS[level];
    const protectedByLevel =
      threshold != null && overallRating > threshold && performance > threshold;
    // 省赛/邀请赛/区域赛达到保护条件时总 Rating 不变；Final 无保护
    if (!protectedByLevel) {
      const overallDelta = (ABILITY_OVERALL_K * (performance - overallRating)) / 400;
      overallRating += overallDelta;
    }

    for (const dimension of ABILITY_DIMENSIONS) {
      current[dimension.id] = next[dimension.id];
    }
    snapshots.push({
      recordId: record.recordId,
      contestName: record.contestName,
      date: formatAbilityDate(record.vpAt || record.createdAt),
      level,
      dimensions: { ...next },
      overall: round(overallRating),
      performance,
      protectedByLevel,
      deltas,
      solved: stats.solved,
      attempted: stats.cellsByAlias.size
    });
  }

  const latest = snapshots[snapshots.length - 1];
  return {
    snapshots,
    current,
    currentOverall: latest?.overall ?? ABILITY_INITIAL_RATING,
    latestDeltas: latest?.deltas ?? {}
  };
}
