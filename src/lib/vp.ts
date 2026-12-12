/**
 * VP 记录：srk 榜单 / vp-session 解析与最终榜单计算。
 *
 * 只做最终榜单，不做回放：
 * - srk.json 提供题目、参赛队伍、每队过题与罚时；
 * - vp-session.json 提供自己的队伍和提交记录，用于把自己的 VP 队伍合成进榜单；
 * - 奖牌线默认为前 10% / 30% / 60%（累计），可在记录里手动覆盖。
 *
 * 这些函数不依赖 Vue / Supabase，便于单测。
 */

export const DEFAULT_MEDAL_PERCENTAGES = { gold: 10, silver: 30, bronze: 60 };

export interface SrkProblem {
  alias: string;
  title: string;
  link: string;
}

export interface VpCell {
  result: string | null;
  solved: boolean;
  tries: number;
  timeSeconds: number | null;
}

export interface VpScoreboardRow {
  rank: number;
  /** 在正式队伍中的排名；打星队伍为 null */
  officialRank: number | null;
  name: string;
  organization: string;
  members: string[];
  markers: string[];
  official: boolean;
  own: boolean;
  solved: number;
  penalty: number;
  cells: VpCell[];
  medal: 'gold' | 'silver' | 'bronze' | null;
}

export interface VpScoreboard {
  problems: SrkProblem[];
  rows: VpScoreboardRow[];
  /** 全部队伍数（含打星） */
  totalTeams: number;
  /** 正式队伍数（奖牌线按这个算） */
  officialTeams: number;
  medalLines: { gold: number; silver: number; bronze: number };
  ownRow: VpScoreboardRow | null;
}

export const CONTEST_TYPES = ['ICPC', 'CCPC', '邀请赛', '省赛', '女赛', '校赛', 'other'] as const;
export type ContestType = (typeof CONTEST_TYPES)[number];

export const CONTEST_TYPE_OPTIONS: ReadonlyArray<{ value: ContestType; label: string }> = [
  { value: 'ICPC', label: 'ICPC' },
  { value: 'CCPC', label: 'CCPC' },
  { value: '邀请赛', label: '邀请赛' },
  { value: '省赛', label: '省赛' },
  { value: '女赛', label: '女赛' },
  { value: '校赛', label: '校赛' },
  { value: 'other', label: '其他' }
];

export function contestTypeLabel(type: string): string {
  return type === 'other' ? '其他' : type;
}

export interface VpRecordFields {
  contest_name: string;
  contest_type: ContestType;
  contest_date: string | null;
  team_name: string | null;
  team_org: string | null;
  rank: number | null;
  total_teams: number | null;
  solved: number | null;
  total_problems: number | null;
  penalty: number | null;
  gold_line: number | null;
  silver_line: number | null;
  bronze_line: number | null;
  contest_url: string | null;
  notes: string;
  raw_srk: unknown;
  raw_session: unknown;
}

export interface VpSummary {
  contestName: string;
  contestType: ContestType;
  contestDate: string | null;
  contestUrl: string | null;
  totalProblems: number;
  totalTeams: number;
  teamName: string | null;
  teamOrg: string | null;
  rank: number | null;
  solved: number | null;
  penalty: number | null;
  goldLine: number;
  silverLine: number;
  bronzeLine: number;
  problems: SrkProblem[];
  rows: VpScoreboard['rows'];
  ownRow: VpScoreboardRow | null;
}

interface LooseObject {
  [key: string]: unknown;
}

function isObject(value: unknown): value is LooseObject {
  return typeof value === 'object' && value !== null;
}

function asObject(value: unknown): LooseObject {
  return isObject(value) ? value : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

export function titleText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (isObject(value)) {
    const zh = asString(value['zh-CN']);
    if (zh) return zh;
    const fallback = asString(value.fallback);
    if (fallback) return fallback;
    for (const item of Object.values(value)) {
      if (typeof item === 'string' && item) return item;
    }
  }
  return '';
}

export function inferContestType(name: string): ContestType {
  if (/女生|女赛|女子|女队/i.test(name)) return '女赛';
  if (/邀请赛|invitational/i.test(name)) return '邀请赛';
  if (/校赛|校内|校园/i.test(name)) return '校赛';
  if (/大学生程序设计(竞赛|大赛)/i.test(name) || /省赛|省级/.test(name)) {
    if (!/ICPC|CCPC|国际大学生程序设计竞赛/i.test(name)) return '省赛';
  }
  if (/CCPC|中国大学生程序设计竞赛/i.test(name)) return 'CCPC';
  if (/ICPC|国际大学生程序设计竞赛/i.test(name)) return 'ICPC';
  return 'other';
}

export function dateFromIso(value: unknown): string | null {
  const date = asString(value);
  if (!date) return null;
  const match = date.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function timeUnitToSeconds(value: number, unit: string): number {
  const normalized = unit.trim().toLowerCase();
  if (['s', 'sec', 'secs', 'second', 'seconds'].includes(normalized)) return value;
  if (['ms', 'millisecond', 'milliseconds'].includes(normalized)) return value / 1000;
  if (['min', 'mins', 'minute', 'minutes'].includes(normalized)) return value * 60;
  if (['h', 'hr', 'hrs', 'hour', 'hours'].includes(normalized)) return value * 3600;
  // 未知单位按秒处理，避免把毫秒/分钟再次放大
  return value;
}

function timeToSeconds(time: unknown): number | null {
  if (!Array.isArray(time) || time.length < 2) return null;
  const value = asNumber(time[0]);
  if (value == null) return null;
  return timeUnitToSeconds(value, asString(time[1]));
}

function parseTimeSeconds(time: unknown): number | null {
  const seconds = timeToSeconds(time);
  return seconds == null ? null : Math.round(seconds);
}

function minutesFromScoreTime(time: unknown): number | null {
  const seconds = timeToSeconds(time);
  return seconds == null ? null : Math.round(seconds / 60);
}

export function defaultMedalLines(
  totalTeams: number,
  percentages = DEFAULT_MEDAL_PERCENTAGES
): { gold: number; silver: number; bronze: number } {
  const total = Math.max(1, totalTeams);
  return {
    gold: Math.max(1, Math.ceil((total * percentages.gold) / 100)),
    silver: Math.max(1, Math.ceil((total * percentages.silver) / 100)),
    bronze: Math.max(1, Math.ceil((total * percentages.bronze) / 100))
  };
}

export function medalOf(
  rank: number,
  lines: { gold: number; silver: number; bronze: number }
): 'gold' | 'silver' | 'bronze' | null {
  if (rank <= lines.gold) return 'gold';
  if (rank <= lines.silver) return 'silver';
  if (rank <= lines.bronze) return 'bronze';
  return null;
}

export function medalLabel(medal: 'gold' | 'silver' | 'bronze' | null): string {
  if (medal === 'gold') return '金牌';
  if (medal === 'silver') return '银牌';
  if (medal === 'bronze') return '铜牌';
  return '';
}

/* ------------------------------------------------------------------ */
/* srk 解析                                                            */
/* ------------------------------------------------------------------ */

export interface ParsedSrk {
  contestName: string;
  contestType: ContestType;
  contestDate: string | null;
  contestUrl: string | null;
  problems: SrkProblem[];
  rows: LooseObject[];
  raw: LooseObject;
}

export function parseSrk(raw: unknown): ParsedSrk {
  if (!isObject(raw)) throw new Error('不是有效的 .srk.json 文件（顶层不是对象）');
  const rows = asArray(raw.rows);
  const problemsRaw = asArray(raw.problems);
  if (rows.length === 0) throw new Error('不是有效的 .srk.json 文件（没有队伍数据）');
  if (problemsRaw.length === 0) throw new Error('不是有效的 .srk.json 文件（没有题目数据）');
  const contest = asObject(raw.contest);
  const contestName = titleText(contest.title) || '未命名比赛';
  const refLinks = asArray(contest.refLinks).map((item) => asObject(item));
  const contestUrl =
    asString(refLinks[0]?.link) ||
    asString(contest.url) ||
    null;
  const problems: SrkProblem[] = problemsRaw.map((item) => {
    const problem = asObject(item);
    return {
      alias: asString(problem.alias) || '?',
      title: titleText(problem.title),
      link: asString(problem.link)
    };
  });
  return {
    contestName,
    contestType: inferContestType(contestName),
    contestDate: dateFromIso(contest.startAt),
    contestUrl,
    problems,
    rows,
    raw
  };
}

/* ------------------------------------------------------------------ */
/* vp-session 解析                                                     */
/* ------------------------------------------------------------------ */

export interface SessionTeamStats {
  teamName: string;
  teamOrg: string;
  members: string[];
  solved: number;
  penalty: number;
  cellsByAlias: Map<string, VpCell>;
}

export function parseSession(raw: unknown): LooseObject {
  if (!isObject(raw)) throw new Error('不是有效的 .vp-session.json 文件（顶层不是对象）');
  const team = asObject(raw.team);
  const submissions = asArray(raw.submissions);
  if (!asString(raw.app) && !asString(team.name) && submissions.length === 0) {
    throw new Error('不是有效的 .vp-session.json 文件（缺少队伍或提交记录）');
  }
  return raw;
}

/** 从 vp-session 的提交记录计算自己队伍的最终过题数 / 罚时（ICPC 规则） */
export function computeSessionStats(session: unknown): SessionTeamStats {
  const raw = asObject(session);
  const team = asObject(raw.team);
  const submissions = asArray(raw.submissions)
    .map((item) => asObject(item))
    .filter((item) => !item.pending)
    .sort((a, b) => (asNumber(a.contestTimeMs) ?? 0) - (asNumber(b.contestTimeMs) ?? 0));

  const groups = new Map<string, LooseObject[]>();
  for (const submission of submissions) {
    const alias = asString(submission.problem);
    if (!alias) continue;
    if (!groups.has(alias)) groups.set(alias, []);
    groups.get(alias)!.push(submission);
  }

  const cellsByAlias = new Map<string, VpCell>();
  let solved = 0;
  let penalty = 0;

  for (const [alias, group] of groups) {
    let accepted: LooseObject | null = null;
    let failures = 0;
    for (const submission of group) {
      if (submission.accepted === true) {
        accepted = submission;
        break;
      }
      failures += 1;
    }
    if (accepted) {
      solved += 1;
      const seconds = Math.round((asNumber(accepted.contestTimeMs) ?? 0) / 1000);
      penalty += Math.floor(seconds / 60) + failures * 20;
      cellsByAlias.set(alias, {
        result: 'AC',
        solved: true,
        tries: failures + 1,
        timeSeconds: seconds
      });
    } else {
      const lastVerdict = group.length > 0 ? asString(group[group.length - 1].verdict) : '';
      cellsByAlias.set(alias, {
        result: lastVerdict || (group.length > 0 ? 'WA' : null),
        solved: false,
        tries: group.length,
        timeSeconds: null
      });
    }
  }

  return {
    teamName: titleText(team.name),
    teamOrg: titleText(team.organization),
    members: asArray(team.members)
      .map((item) => (typeof item === 'string' ? item : titleText(asObject(item).name)))
      .filter(Boolean),
    solved,
    penalty,
    cellsByAlias
  };
}

/* ------------------------------------------------------------------ */
/* 榜单合成                                                            */
/* ------------------------------------------------------------------ */

function buildSrkRow(row: LooseObject, problems: SrkProblem[]): VpScoreboardRow {
  const user = asObject(row.user);
  const score = asObject(row.score);
  const statuses = asArray(row.statuses);
  const cells: VpCell[] = problems.map((_, index) => {
    const status = asObject(statuses[index]);
    const result = status.result == null ? null : asString(status.result);
    const solved = result === 'AC' || result === 'FB';
    const timeSeconds = solved ? parseTimeSeconds(status.time) : null;
    const tries = Math.max(solved ? 1 : 0, asNumber(status.tries) ?? 0);
    return { result, solved, tries, timeSeconds };
  });
  const solvedValue = asNumber(score.value) ?? cells.filter((cell) => cell.solved).length;
  const penalty = minutesFromScoreTime(score.time) ?? 0;
  const members = asArray(user.teamMembers)
    .map((item) => {
      const member = asObject(item);
      return {
        name: titleText(member.name),
        role: titleText(member.role) || asString(member.role)
      };
    })
    .filter((member) => member.name && !/coach|教练/i.test(member.role))
    .map((member) => member.name);
  return {
    rank: 0,
    officialRank: null,
    name: titleText(user.name) || '未命名队伍',
    organization: titleText(user.organization),
    members,
    markers: asArray(user.markers).map((item) => asString(item)).filter(Boolean),
    official: user.official !== false,
    own: false,
    solved: solvedValue,
    penalty,
    cells,
    medal: null
  };
}

function buildOwnRow(stats: SessionTeamStats, problems: SrkProblem[]): VpScoreboardRow {
  const cells: VpCell[] = problems.map(
    (problem) => stats.cellsByAlias.get(problem.alias) ?? { result: null, solved: false, tries: 0, timeSeconds: null }
  );
  return {
    rank: 0,
    officialRank: null,
    name: stats.teamName || '我的队伍',
    organization: stats.teamOrg,
    members: stats.members,
    markers: [],
    official: true,
    own: true,
    solved: stats.solved,
    penalty: stats.penalty,
    cells,
    medal: null
  };
}

function sortRows(rows: VpScoreboardRow[]): void {
  rows.sort(
    (a, b) =>
      b.solved - a.solved ||
      a.penalty - b.penalty ||
      a.name.localeCompare(b.name, 'zh-CN')
  );
}

export function buildScoreboard(
  record: Pick<VpRecordFields, 'raw_srk' | 'raw_session' | 'gold_line' | 'silver_line' | 'bronze_line'>
): VpScoreboard | null {
  const srkRaw = asObject(record.raw_srk);
  if (!Array.isArray(srkRaw.rows) || !Array.isArray(srkRaw.problems)) return null;
  let parsed: ParsedSrk;
  try {
    parsed = parseSrk(srkRaw);
  } catch {
    return null;
  }

  const allRows = parsed.rows.map((row) => buildSrkRow(asObject(row), parsed.problems));

  const session = record.raw_session == null ? null : asObject(record.raw_session);
  const hasSession = Boolean(session && Object.keys(session).length > 0);
  const stats = hasSession ? computeSessionStats(session) : null;
  const ownRow = stats ? buildOwnRow(stats, parsed.problems) : null;

  const rows = [...allRows, ...(ownRow ? [ownRow] : [])];
  sortRows(rows);
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });

  // 奖牌只属于正式队伍：按正式队伍内部排名计算，打星队伍不参与奖牌
  const officialRows = rows.filter((row) => row.official);
  officialRows.forEach((row, index) => {
    row.officialRank = index + 1;
  });
  rows.filter((row) => !row.official).forEach((row) => {
    row.officialRank = null;
  });

  const totalTeams = rows.length;
  const officialTeams = officialRows.length;
  const defaultLines = defaultMedalLines(Math.max(1, officialTeams));
  const medalLines = {
    gold: record.gold_line ?? defaultLines.gold,
    silver: record.silver_line ?? defaultLines.silver,
    bronze: record.bronze_line ?? defaultLines.bronze
  };
  for (const row of rows) {
    row.medal =
      row.official && row.officialRank != null ? medalOf(row.officialRank, medalLines) : null;
  }

  return {
    problems: parsed.problems,
    rows,
    totalTeams,
    officialTeams,
    medalLines,
    ownRow: rows.find((row) => row.own) ?? null
  };
}

/* ------------------------------------------------------------------ */
/* 导入预览：给创建表单自动填值                                         */
/* ------------------------------------------------------------------ */

export function summarizeImport(rawSrk: unknown, rawSession?: unknown): VpSummary {
  const parsed = parseSrk(rawSrk);
  const session = rawSession == null ? null : parseSession(rawSession);
  const hasSession = Boolean(session);
  const stats = hasSession ? computeSessionStats(session) : null;
  const totalTeams = parsed.rows.length + (stats ? 1 : 0);
  const officialTeams =
    parsed.rows.filter((row) => asObject(asObject(row).user).official !== false).length +
    (stats ? 1 : 0);
  const lines = defaultMedalLines(Math.max(1, officialTeams));

  const pseudoRecord: Pick<VpRecordFields, 'raw_srk' | 'raw_session' | 'gold_line' | 'silver_line' | 'bronze_line'> = {
    raw_srk: parsed.raw,
    raw_session: session,
    gold_line: null,
    silver_line: null,
    bronze_line: null
  };
  const scoreboard = buildScoreboard(pseudoRecord);

  return {
    contestName: parsed.contestName,
    contestType: parsed.contestType,
    contestDate: parsed.contestDate,
    contestUrl: parsed.contestUrl,
    totalProblems: parsed.problems.length,
    totalTeams,
    teamName: stats?.teamName || null,
    teamOrg: stats?.teamOrg || null,
    rank: scoreboard?.ownRow?.rank ?? null,
    solved: stats?.solved ?? null,
    penalty: stats?.penalty ?? null,
    goldLine: scoreboard?.medalLines.gold ?? lines.gold,
    silverLine: scoreboard?.medalLines.silver ?? lines.silver,
    bronzeLine: scoreboard?.medalLines.bronze ?? lines.bronze,
    problems: parsed.problems,
    rows: scoreboard?.rows ?? [],
    ownRow: scoreboard?.ownRow ?? null
  };
}

/** 分钟数 → 人类可读罚时 */
export function formatPenalty(minutes: number | null | undefined): string {
  if (minutes == null) return '—';
  return String(Math.round(minutes));
}
