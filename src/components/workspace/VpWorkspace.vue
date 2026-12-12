<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { useAuth } from '../../composables/useAuth';
import { withBase } from '../../utils/url';
import {
  CONTEST_TYPE_OPTIONS,
  contestTypeLabel,
  computeSessionStats,
  defaultMedalLines,
  formatPenalty,
  medalLabel,
  parseSession,
  parseSrk,
  summarizeImport
} from '../../lib/vp';
import type { ContestType, VpScoreboard, VpSummary } from '../../lib/vp';
import { parseAbilityFile, summarizeAbilityFile, dimensionLabel, abilityRatingClass, computePerformanceFromCells, performanceFieldFromSrk, formatAbilityDate, vpTimestampOf } from '../../lib/ability';
import type { AbilityFileSummary } from '../../lib/ability';
import { buildContestBoard, participationTypeOf, participationLabel } from '../../lib/contest';
import type { ParticipationType } from '../../lib/contest';

const configured = isSupabaseConfigured;
const { isOwner } = useAuth();

const LIST_FIELDS = '*';

interface VpRecord {
  id: string;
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
  selected_team_index?: number | null;
  raw_srk?: unknown;
  raw_session?: unknown;
  problem_meta?: unknown;
  created_at: string;
  updated_at: string;
}

interface RecordDraft {
  contestName: string;
  contestType: ContestType;
  contestDate: string;
  teamName: string;
  teamOrg: string;
  rank: string;
  totalTeams: string;
  solved: string;
  totalProblems: string;
  penalty: string;
  goldLine: string;
  silverLine: string;
  bronzeLine: string;
  contestUrl: string;
  notes: string;
}

const loading = ref(true);
const loadError = ref('');
const toast = ref('');
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const records = ref<VpRecord[]>([]);
const recordSearch = ref('');
const recordTypeFilter = ref<'all' | ParticipationType>('all');
const recordTypeOptions: Array<{ id: 'all' | ParticipationType; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'none', label: '未参加' },
  { id: 'vp', label: '已VP' },
  { id: 'onsite', label: '已参加' }
];
const detailId = ref('');
const detailRecord = ref<VpRecord | null>(null);
const detailLoading = ref(false);
const detailError = ref('');

const recordModalOpen = ref(false);
const editingId = ref('');
const recordError = ref('');
const savingRecord = ref(false);
const draft = ref<RecordDraft>(emptyDraft());
const srkRaw = ref<unknown | null>(null);
const sessionRaw = ref<unknown | null>(null);
const abilityRaw = ref<unknown | null>(null);
const srkName = ref('');
const sessionName = ref('');
const abilityName = ref('');
const importPreview = ref<VpSummary | null>(null);
const abilityPreview = ref<AbilityFileSummary | null>(null);
const abilityError = ref('');
const existingAbility = ref(false);
const editingHasSession = ref(false);
const readingFile = ref(false);
const dragTarget = ref<'' | 'srk' | 'session' | 'ability'>('');

const pickerOpen = ref(false);
const pickerSearch = ref('');
const pickerSaving = ref(false);
const pickerError = ref('');

const medalDraft = ref({ gold: '', silver: '', bronze: '' });
const savingMedal = ref(false);

function emptyDraft(): RecordDraft {
  return {
    contestName: '',
    contestType: 'ICPC',
    contestDate: '',
    teamName: '',
    teamOrg: '',
    rank: '',
    totalTeams: '',
    solved: '',
    totalProblems: '',
    penalty: '',
    goldLine: '',
    silverLine: '',
    bronzeLine: '',
    contestUrl: '',
    notes: ''
  };
}

function showToast(message: string) {
  toast.value = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.value = '';
  }, 2600);
}

function errorText(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : String(error);
  if (/selected_team_index/i.test(message)) {
    return '数据库还缺少 selected_team_index 列：请先在 Supabase SQL Editor 执行 supabase/migrations/20261213_contest_participation.sql';
  }
  if (/problem_meta/i.test(message)) {
    return '数据库还缺少 problem_meta 列：请先在 Supabase SQL Editor 执行 supabase/migrations/20261209_vp_ability_meta.sql';
  }
  if (/PGRST204/i.test(message)) {
    return '数据库缺少新增列，请先执行最新的 Supabase migration';
  }
  if (/row-level security|permission denied|42501|new row violates/i.test(message)) {
    return '没有权限：请确认已用站主账号登录';
  }
  return message;
}

function toOptionalInt(value: string | number, label: string, min = 0): number | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number) || !Number.isInteger(number) || number < min) {
    throw new Error(`${label}需要是大于等于 ${min} 的整数`);
  }
  return number;
}

function toOptionalNumber(value: string | number, label: string): number | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${label}需要是大于等于 0 的数字`);
  }
  return number;
}

const board = computed<VpScoreboard | null>(() => {
  if (!detailRecord.value) return null;
  return buildContestBoard(detailRecord.value);
});

const boardSearch = ref('');

const filteredBoardRows = computed(() => {
  const rows = board.value?.rows ?? [];
  const query = boardSearch.value.trim().toLowerCase();
  if (!query) return rows;
  return rows.filter((row) =>
    `${row.name} ${row.organization} ${row.members.join(' ')}`.toLowerCase().includes(query)
  );
});

function boardRowIndex(row: VpScoreboard['rows'][number]): number {
  return board.value?.rows.indexOf(row) ?? -1;
}

function contestTypeOf(record: VpRecord): ParticipationType {
  return participationTypeOf(record);
}

function isUnparticipated(record: VpRecord): boolean {
  return contestTypeOf(record) === 'none';
}

function participationLabelOf(record: VpRecord): string {
  return participationLabel(contestTypeOf(record));
}

const recordBoards = computed<Record<string, VpScoreboard | null>>(() => {
  const result: Record<string, VpScoreboard | null> = {};
  for (const record of records.value) result[record.id] = buildContestBoard(record);
  return result;
});

const filteredRecords = computed(() => {
  const query = recordSearch.value.trim().toLowerCase();
  return records.value.filter((record) => {
    if (recordTypeFilter.value !== 'all' && contestTypeOf(record) !== recordTypeFilter.value) {
      return false;
    }
    if (query && !record.contest_name.toLowerCase().includes(query)) return false;
    return true;
  });
});

const autoLineValues = computed(() => {
  const total = board.value?.officialTeams ?? detailRecord.value?.total_teams ?? 1;
  return defaultMedalLines(total);
});

const detailParticipationType = computed<ParticipationType>(() =>
  detailRecord.value ? participationTypeOf(detailRecord.value) : 'none'
);
const displayRank = computed(() =>
  detailParticipationType.value === 'none' ? null : (board.value?.ownRow?.rank ?? detailRecord.value?.rank ?? null)
);
const displaySolved = computed(() =>
  detailParticipationType.value === 'none' ? null : (board.value?.ownRow?.solved ?? detailRecord.value?.solved ?? null)
);
const displayPenalty = computed(() =>
  detailParticipationType.value === 'none' ? null : (board.value?.ownRow?.penalty ?? detailRecord.value?.penalty ?? null)
);
const displayTotalTeams = computed(() =>
  detailParticipationType.value === 'none' ? null : (board.value?.totalTeams ?? detailRecord.value?.total_teams ?? null)
);
const displayOfficialRank = computed(() =>
  detailParticipationType.value === 'none' ? null : (board.value?.ownRow?.officialRank ?? null)
);
const displayOfficialTeams = computed(() =>
  detailParticipationType.value === 'none' ? null : (board.value?.officialTeams ?? null)
);
const displayTotalProblems = computed(
  () => board.value?.problems.length ?? detailRecord.value?.total_problems ?? null
);
const displayTeamName = computed(() =>
  detailParticipationType.value === 'none' ? '' : (board.value?.ownRow?.name ?? detailRecord.value?.team_name ?? '')
);
const displayTeamOrg = computed(
  () => board.value?.ownRow?.organization ?? detailRecord.value?.team_org ?? ''
);
const displayMedalLines = computed(() => {
  if (board.value) return board.value.medalLines;
  const record = detailRecord.value;
  const auto = defaultMedalLines(record?.total_teams ?? 1);
  return {
    gold: record?.gold_line ?? auto.gold,
    silver: record?.silver_line ?? auto.silver,
    bronze: record?.bronze_line ?? auto.bronze
  };
});

interface OfficialInfo {
  totalRank: number | null;
  totalTeams: number | null;
  officialRank: number | null;
  officialTeams: number | null;
}

/** 列表卡片也显示总排名和正式排名；旧记录没有存正式名次，运行时从 srk 计算 */
const officialInfo = computed<Record<string, OfficialInfo>>(() => {
  const result: Record<string, OfficialInfo> = {};
  for (const record of records.value) {
    if (isUnparticipated(record)) {
      result[record.id] = {
        totalRank: null,
        totalTeams: null,
        officialRank: null,
        officialTeams: null
      };
      continue;
    }
    try {
      const scoreboard = recordBoards.value[record.id] ?? null;
      if (scoreboard?.ownRow) {
        result[record.id] = {
          totalRank: scoreboard.ownRow.rank,
          totalTeams: scoreboard.totalTeams,
          officialRank: scoreboard.ownRow.officialRank,
          officialTeams: scoreboard.officialTeams
        };
      } else {
        result[record.id] = {
          totalRank: record.rank,
          totalTeams: record.total_teams,
          officialRank: null,
          officialTeams: null
        };
      }
    } catch {
      result[record.id] = {
        totalRank: record.rank,
        totalTeams: record.total_teams,
        officialRank: null,
        officialTeams: null
      };
    }
  }
  return result;
});

function infoFor(record: VpRecord): OfficialInfo {
  if (isUnparticipated(record)) {
    return { totalRank: null, totalTeams: null, officialRank: null, officialTeams: null };
  }
  return (
    officialInfo.value[record.id] ?? {
      totalRank: null,
      totalTeams: null,
      officialRank: null,
      officialTeams: null
    }
  );
}

function performanceFromBoard(record: VpRecord, scoreboard: VpScoreboard | null): number | null {
  if (isUnparticipated(record) || !scoreboard?.ownRow || record.problem_meta == null) return null;
  try {
    const file = parseAbilityFile(record.problem_meta);
    const cells = new Map<string, { solved: boolean; tries: number; timeSeconds: number | null }>();
    scoreboard.problems.forEach((problem, index) => {
      const cell = scoreboard.ownRow?.cells[index];
      if (cell) cells.set(problem.alias, { solved: cell.solved, tries: cell.tries, timeSeconds: cell.timeSeconds });
    });
    const field = record.raw_srk != null ? performanceFieldFromSrk(record.raw_srk) : null;
    return computePerformanceFromCells(file, cells, field);
  } catch {
    return null;
  }
}

const performanceInfo = computed<Record<string, number | null>>(() => {
  const result: Record<string, number | null> = {};
  for (const record of records.value) {
    result[record.id] = performanceFromBoard(record, recordBoards.value[record.id] ?? null);
  }
  return result;
});

function performanceFor(record: VpRecord): number | null {
  return performanceInfo.value[record.id] ?? null;
}

function solvedFor(record: VpRecord): number | null {
  const own = recordBoards.value[record.id]?.ownRow;
  return own?.solved ?? record.solved;
}

function penaltyFor(record: VpRecord): number | null {
  const own = recordBoards.value[record.id]?.ownRow;
  return own?.penalty ?? record.penalty;
}

function formatPerformance(value: number | null): string {
  return value == null ? '—' : String(Math.round(value));
}

function performanceClass(value: number | null): string {
  return value == null ? '' : abilityRatingClass(value);
}

const detailPerformance = computed(() => {
  const record = detailRecord.value;
  return record ? performanceFromBoard(record, board.value) : null;
});

const detailAbilityFile = computed(() => {
  const raw = detailRecord.value?.problem_meta;
  if (!raw) return null;
  try {
    return parseAbilityFile(raw);
  } catch {
    return null;
  }
});

const detailAbilityProblems = computed(() => {
  const file = detailAbilityFile.value;
  if (!file) return [];
  const cells = detailProblemCells.value;
  return file.problems.map((problem) => {
    const cell = cells.get(problem.alias);
    const outcome = cell?.solved ? 'solved' : cell && cell.tries > 0 ? 'failed' : 'untried';
    return {
      ...problem,
      dimensionLabels: problem.dimensions.map((dimension) => dimensionLabel(dimension)),
      outcome
    };
  });
});

const detailPerformanceField = computed(() => {
  const record = detailRecord.value;
  return record?.raw_srk != null ? performanceFieldFromSrk(record.raw_srk) : null;
});

const pickerRows = computed(() => {
  const scoreboard = board.value;
  if (!scoreboard) return [];
  const query = pickerSearch.value.trim().toLowerCase();
  return scoreboard.rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => {
      if (!query) return true;
      return `${row.name} ${row.organization} ${row.members.join(' ')}`.toLowerCase().includes(query);
    })
    .slice(0, 400);
});

function openTeamPicker() {
  pickerSearch.value = '';
  pickerError.value = '';
  pickerOpen.value = true;
}

async function chooseTeam(index: number) {
  const record = detailRecord.value;
  const scoreboard = board.value;
  const row = scoreboard?.rows[index];
  if (!record || !row) return;
  pickerSaving.value = true;
  pickerError.value = '';
  try {
    const { error } = await getSupabase()
      .from('vp_records')
      .update({
        selected_team_index: index,
        team_name: row.name,
        team_org: row.organization,
        rank: row.rank,
        total_teams: scoreboard.totalTeams,
        solved: row.solved,
        penalty: row.penalty
      })
      .eq('id', record.id);
    if (error) throw error;
    pickerOpen.value = false;
    await loadRecords();
    await loadDetail(record.id);
    showToast('已选定参赛队伍');
  } catch (error) {
    pickerError.value = errorText(error);
  } finally {
    pickerSaving.value = false;
  }
}

const detailRowPerformances = computed<(number | null)[]>(() => {
  const currentBoard = board.value;
  const file = detailAbilityFile.value;
  if (!currentBoard || !file) return [];
  return currentBoard.rows.map((row) => {
    // 自己的汇总和卡片以 session 提交记录计算，榜单行保持一致
    if (row.own && detailPerformance.value != null) return detailPerformance.value;
    const cells = new Map<string, { solved: boolean; tries: number; timeSeconds: number | null }>();
    currentBoard.problems.forEach((problem, index) => {
      const cell = row.cells[index];
      if (cell) cells.set(problem.alias, { solved: cell.solved, tries: cell.tries, timeSeconds: cell.timeSeconds });
    });
    return computePerformanceFromCells(file, cells, detailPerformanceField.value);
  });
});

function rowPerformance(index: number): number | null {
  return detailRowPerformances.value[index] ?? null;
}

const detailProblemCells = computed(() => {
  const record = detailRecord.value;
  const cells = new Map<string, { solved: boolean; tries: number; timeSeconds: number | null }>();
  if (record?.raw_session) {
    try {
      const stats = computeSessionStats(record.raw_session);
      for (const [alias, cell] of stats.cellsByAlias) {
        cells.set(alias, { solved: cell.solved, tries: cell.tries, timeSeconds: cell.timeSeconds });
      }
      return cells;
    } catch {
      // fall through to scoreboard cells
    }
  }
  const currentBoard = board.value;
  if (currentBoard?.ownRow) {
    currentBoard.problems.forEach((problem, index) => {
      const cell = currentBoard.ownRow?.cells[index];
      if (cell) cells.set(problem.alias, { solved: cell.solved, tries: cell.tries, timeSeconds: cell.timeSeconds });
    });
  }
  return cells;
});

/* ------------------------------------------------------------------ */
/* 数据加载 / 路由                                                     */
/* ------------------------------------------------------------------ */

function sortTimeOf(record: VpRecord): string {
  // VP 过的比赛按实际 VP 时间；未 VP（未参加 / 已参加）按比赛时间
  if (participationTypeOf(record) === 'vp') {
    return vpTimestampOf(record.raw_session, record.created_at);
  }
  if (record.contest_date) return `${record.contest_date}T00:00:00`;
  return record.created_at;
}

async function loadRecords() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const { data, error } = await getSupabase().from('vp_records').select(LIST_FIELDS);
    if (error) throw error;
    const rows = (data ?? []) as VpRecord[];
    rows.sort((a, b) => {
      const timeA = sortTimeOf(a);
      const timeB = sortTimeOf(b);
      if (timeA !== timeB) return timeB.localeCompare(timeA);
      return b.created_at.localeCompare(a.created_at);
    });
    records.value = rows;
  } catch (error) {
    loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}

async function loadDetail(id: string) {
  if (!configured) return;
  boardSearch.value = '';
  detailLoading.value = true;
  detailError.value = '';
  try {
    const { data, error } = await getSupabase().from('vp_records').select('*').eq('id', id).single();
    if (error) throw error;
    detailRecord.value = data as VpRecord;
    syncMedalDraft();
  } catch (error) {
    detailError.value = errorText(error);
  } finally {
    detailLoading.value = false;
  }
}

function syncMedalDraft() {
  const record = detailRecord.value;
  if (!record) return;
  const auto = defaultMedalLines(board.value?.officialTeams ?? record.total_teams ?? 1);
  medalDraft.value = {
    gold: String(record.gold_line ?? auto.gold),
    silver: String(record.silver_line ?? auto.silver),
    bronze: String(record.bronze_line ?? auto.bronze)
  };
}

function syncFromUrl() {
  const id = new URLSearchParams(window.location.search).get('id') || '';
  if (!id) {
    detailId.value = '';
    detailRecord.value = null;
    return;
  }
  if (id === detailId.value && detailRecord.value) return;
  detailId.value = id;
  void loadDetail(id);
}

function openRecord(id: string) {
  history.pushState({}, '', `${withBase('/vp/')}?id=${encodeURIComponent(id)}`);
  detailId.value = id;
  void loadDetail(id);
}

function backToList() {
  history.pushState({}, '', withBase('/vp/'));
  detailId.value = '';
  detailRecord.value = null;
}

onMounted(() => {
  void loadRecords();
  window.addEventListener('popstate', syncFromUrl);
  syncFromUrl();
});
onUnmounted(() => {
  window.removeEventListener('popstate', syncFromUrl);
});

/* ------------------------------------------------------------------ */
/* 新建 / 编辑                                                         */
/* ------------------------------------------------------------------ */

function openImport() {
  editingId.value = '';
  draft.value = emptyDraft();
  srkRaw.value = null;
  sessionRaw.value = null;
  abilityRaw.value = null;
  srkName.value = '';
  sessionName.value = '';
  abilityName.value = '';
  importPreview.value = null;
  abilityPreview.value = null;
  abilityError.value = '';
  existingAbility.value = false;
  editingHasSession.value = false;
  recordError.value = '';
  recordModalOpen.value = true;
}

function openEdit(record: VpRecord) {
  editingId.value = record.id;
  srkRaw.value = record.raw_srk ?? null;
  sessionRaw.value = null;
  abilityRaw.value = null;
  srkName.value = '';
  sessionName.value = '';
  abilityName.value = '';
  importPreview.value = null;
  abilityPreview.value = null;
  abilityError.value = '';
  existingAbility.value = Boolean(record.problem_meta);
  editingHasSession.value = record.raw_session != null;
  draft.value = {
    contestName: record.contest_name,
    contestType: record.contest_type,
    contestDate: record.contest_date ?? '',
    teamName: record.team_name ?? '',
    teamOrg: record.team_org ?? '',
    rank: record.rank == null ? '' : String(record.rank),
    totalTeams: record.total_teams == null ? '' : String(record.total_teams),
    solved: record.solved == null ? '' : String(record.solved),
    totalProblems: record.total_problems == null ? '' : String(record.total_problems),
    penalty: record.penalty == null ? '' : String(record.penalty),
    goldLine: record.gold_line == null ? '' : String(record.gold_line),
    silverLine: record.silver_line == null ? '' : String(record.silver_line),
    bronzeLine: record.bronze_line == null ? '' : String(record.bronze_line),
    contestUrl: record.contest_url ?? '',
    notes: record.notes
  };
  recordError.value = '';
  recordModalOpen.value = true;
}

function closeRecordModal() {
  if (savingRecord.value) return;
  recordModalOpen.value = false;
}

function readJsonFile(file: File): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)));
      } catch {
        reject(new Error(`${file.name} 不是合法的 JSON 文件`));
      }
    };
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsText(file);
  });
}

function detectVpFile(raw: unknown): 'srk' | 'session' | 'ability' | '' {
  if (typeof raw !== 'object' || raw === null) return '';
  const object = raw as Record<string, unknown>;
  if (Array.isArray(object.rows) && Array.isArray(object.problems)) return 'srk';
  if (Array.isArray(object.problems) && !Array.isArray(object.rows)) {
    const problems = object.problems as unknown[];
    if (
      object.difficultyScale ||
      problems.some((problem) => {
        const item = typeof problem === 'object' && problem !== null ? (problem as Record<string, unknown>) : {};
        return item.difficulty != null && item.dimensions != null;
      })
    ) {
      return 'ability';
    }
  }
  if (
    object.team ||
    Array.isArray(object.submissions) ||
    typeof object.app === 'string' ||
    typeof object.exportedAt === 'string'
  ) {
    return 'session';
  }
  return '';
}

const abilityCoverage = computed(() => {
  if (!abilityRaw.value) return '';
  try {
    const ability = parseAbilityFile(abilityRaw.value);
    if (!srkRaw.value) return '';
    const parsed = parseSrk(srkRaw.value);
    const srkAliases = new Set(parsed.problems.map((problem) => problem.alias));
    const metaAliases = new Set(ability.problems.map((problem) => problem.alias));
    const missing = [...srkAliases].filter((alias) => !metaAliases.has(alias));
    const extra = [...metaAliases].filter((alias) => !srkAliases.has(alias));
    return `${ability.problems.length} 题${
      missing.length ? `；缺少 ${missing.join('、')}` : ''
    }${extra.length ? `；多出 ${extra.join('、')}` : ''}`;
  } catch {
    return '';
  }
});

function applyImportSummary() {
  if (!srkRaw.value) return;
  try {
    const summary = summarizeImport(srkRaw.value, sessionRaw.value ?? undefined);
    importPreview.value = summary;
    draft.value.contestName = summary.contestName;
    draft.value.contestType = summary.contestType;
    draft.value.contestDate = summary.contestDate ?? '';
    if (summary.contestUrl) draft.value.contestUrl = summary.contestUrl;
    draft.value.totalProblems = String(summary.totalProblems);
    draft.value.totalTeams = String(summary.totalTeams);
    draft.value.goldLine = String(summary.goldLine);
    draft.value.silverLine = String(summary.silverLine);
    draft.value.bronzeLine = String(summary.bronzeLine);
    if (sessionRaw.value) {
      draft.value.teamName = summary.teamName ?? '';
      draft.value.teamOrg = summary.teamOrg ?? '';
      draft.value.rank = summary.rank == null ? '' : String(summary.rank);
      draft.value.solved = summary.solved == null ? '' : String(summary.solved);
      draft.value.penalty = summary.penalty == null ? '' : String(summary.penalty);
    }
  } catch (error) {
    recordError.value = errorText(error);
  }
}

/** 处理一个或多个文件：按 JSON 内容自动识别 srk / vp-session，与拖入顺序无关 */
async function processFiles(files: File[]) {
  if (files.length === 0) return;
  readingFile.value = true;
  recordError.value = '';
  let changed = false;
  // 只有 srk / session 变化才重新推导比赛信息；只导入 ability 不能覆盖手动填写的比赛链接等字段
  let shouldSummarize = false;
  for (const file of files) {
    try {
      const raw = await readJsonFile(file);
      const kind = detectVpFile(raw);
      if (kind === 'srk') {
        parseSrk(raw);
        srkRaw.value = raw;
        srkName.value = file.name;
        changed = true;
        shouldSummarize = true;
      } else if (kind === 'session') {
        parseSession(raw);
        sessionRaw.value = raw;
        sessionName.value = file.name;
        changed = true;
        shouldSummarize = true;
      } else if (kind === 'ability') {
        const ability = parseAbilityFile(raw);
        abilityRaw.value = raw;
        abilityName.value = file.name;
        abilityPreview.value = summarizeAbilityFile(ability);
        abilityError.value = '';
        changed = true;
      } else {
        recordError.value = `无法识别 ${file.name}：需要 .srk.json、.vp-session.json 或 .vp-ability.json`;
      }
    } catch (error) {
      const message = errorText(error);
      if (file.name.toLowerCase().includes('ability')) {
        abilityError.value = message;
      } else {
        recordError.value = message;
      }
    }
  }
  if (changed && shouldSummarize && srkRaw.value) applyImportSummary();
  readingFile.value = false;
}

async function onFileInput(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  await processFiles(files);
}

function onDropFiles(event: DragEvent) {
  dragTarget.value = '';
  const files = Array.from(event.dataTransfer?.files ?? []);
  void processFiles(files);
}

function onDragOver(target: 'srk' | 'session' | 'ability') {
  dragTarget.value = target;
}

async function saveRecord() {
  recordError.value = '';
  const name = draft.value.contestName.trim();
  if (!name) {
    recordError.value = '请填写比赛名';
    return;
  }
  let rank: number | null = null;
  let totalTeams: number | null = null;
  let solved: number | null = null;
  let totalProblems: number | null = null;
  let penalty: number | null = null;
  let goldLine: number | null = null;
  let silverLine: number | null = null;
  let bronzeLine: number | null = null;
  try {
    rank = toOptionalInt(draft.value.rank, '排名', 1);
    totalTeams = toOptionalInt(draft.value.totalTeams, '总队伍数', 1);
    solved = toOptionalInt(draft.value.solved, '通过数', 0);
    totalProblems = toOptionalInt(draft.value.totalProblems, '总题数', 1);
    penalty = toOptionalNumber(draft.value.penalty, '罚时');
    goldLine = toOptionalInt(draft.value.goldLine, '金牌线', 1);
    silverLine = toOptionalInt(draft.value.silverLine, '银牌线', 1);
    bronzeLine = toOptionalInt(draft.value.bronzeLine, '铜牌线', 1);
    if ([goldLine, silverLine, bronzeLine].every((line) => line != null)) {
      if (!(goldLine! < silverLine! && silverLine! < bronzeLine!)) {
        throw new Error('奖牌线需要满足：金牌线 < 银牌线 < 铜牌线');
      }
    }
  } catch (error) {
    recordError.value = errorText(error);
    return;
  }

  savingRecord.value = true;
  try {
    const supabase = getSupabase();
    const payload = {
      contest_name: name,
      contest_type: draft.value.contestType,
      contest_date: draft.value.contestDate || null,
      team_name: draft.value.teamName.trim() || null,
      team_org: draft.value.teamOrg.trim() || null,
      rank,
      total_teams: totalTeams,
      solved,
      total_problems: totalProblems,
      penalty,
      gold_line: goldLine,
      silver_line: silverLine,
      bronze_line: bronzeLine,
      contest_url: draft.value.contestUrl.trim() || null,
      notes: draft.value.notes
    };
    if (editingId.value) {
      const editPayload = {
        ...payload,
        ...(abilityRaw.value !== null ? { problem_meta: abilityRaw.value } : {}),
        ...(sessionRaw.value !== null ? { raw_session: sessionRaw.value } : {})
      };
      const { error } = await supabase.from('vp_records').update(editPayload).eq('id', editingId.value);
      if (error) throw error;
      recordModalOpen.value = false;
      await loadRecords();
      if (detailId.value === editingId.value) await loadDetail(editingId.value);
      showToast('记录已更新');
    } else {
      const { data, error } = await supabase
        .from('vp_records')
        .insert({
          ...payload,
          raw_srk: srkRaw.value ?? { type: 'manual' },
          raw_session: sessionRaw.value ?? null,
          problem_meta: abilityRaw.value ?? null
        })
        .select('id')
        .single();
      if (error) throw error;
      const id = (data as { id: string }).id;
      recordModalOpen.value = false;
      await loadRecords();
      openRecord(id);
      showToast('比赛记录已创建');
    }
  } catch (error) {
    recordError.value = errorText(error);
  } finally {
    savingRecord.value = false;
  }
}

async function deleteRecord(record: VpRecord) {
  if (!window.confirm(`删除比赛记录「${record.contest_name}」？`)) return;
  try {
    const { error } = await getSupabase().from('vp_records').delete().eq('id', record.id);
    if (error) throw error;
    if (detailId.value === record.id) backToList();
    await loadRecords();
    showToast('记录已删除');
  } catch (error) {
    showToast(errorText(error));
  }
}

/* ------------------------------------------------------------------ */
/* 奖牌线                                                              */
/* ------------------------------------------------------------------ */

async function saveMedalLines(mode: 'manual' | 'auto') {
  const record = detailRecord.value;
  if (!record) return;
  savingMedal.value = true;
  try {
    let payload: { gold_line: number | null; silver_line: number | null; bronze_line: number | null };
    if (mode === 'auto') {
      payload = { gold_line: null, silver_line: null, bronze_line: null };
    } else {
      const gold = toOptionalInt(medalDraft.value.gold, '金牌线', 1);
      const silver = toOptionalInt(medalDraft.value.silver, '银牌线', 1);
      const bronze = toOptionalInt(medalDraft.value.bronze, '铜牌线', 1);
      if (gold == null || silver == null || bronze == null) {
        throw new Error('请填写完整的金/银/铜线');
      }
      if (!(gold < silver && silver < bronze)) {
        throw new Error('奖牌线需要满足：金牌线 < 银牌线 < 铜牌线');
      }
      payload = { gold_line: gold, silver_line: silver, bronze_line: bronze };
    }
    const { error } = await getSupabase().from('vp_records').update(payload).eq('id', record.id);
    if (error) throw error;
    await loadDetail(record.id);
    showToast(mode === 'auto' ? '已恢复自动奖牌线' : '奖牌线已覆盖');
  } catch (error) {
    showToast(errorText(error));
  } finally {
    savingMedal.value = false;
  }
}

/* ------------------------------------------------------------------ */
/* 榜单展示辅助                                                        */
/* ------------------------------------------------------------------ */

function formatDate(value: string | null): string {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

/** VP 实际时间（优先 session.firstStartedAt / exportedAt），不是 srk 的比赛日期 */
function vpTimeOf(record: VpRecord): string {
  return vpTimestampOf(record.raw_session, record.created_at);
}

function formatVpDate(record: VpRecord): string {
  return formatDate(formatAbilityDate(vpTimeOf(record)));
}

function cellText(timeSeconds: number | null): string {
  if (timeSeconds == null) return '';
  return String(Math.floor(timeSeconds / 60));
}

function triesText(cell: { solved: boolean; result: string | null; tries: number }): string {
  if (cell.solved) return cell.tries > 1 ? `+${cell.tries - 1}` : '';
  if (cell.result) return `-${cell.tries}`;
  return '';
}

function cellTitle(index: number): string {
  const problem = board.value?.problems[index];
  return problem ? `${problem.alias} · ${problem.title || '题目'}` : '';
}

function medalSeparatorAfter(index: number): 'gold' | 'silver' | 'bronze' | null {
  const rows = board.value?.rows;
  if (!rows) return null;
  const current = rows[index];
  if (!current.medal) return null;
  // 跳过打星队伍，找下一条真正有奖牌的行；避免每个打星队伍上方都冒出一条牌子线
  for (let nextIndex = index + 1; nextIndex < rows.length; nextIndex += 1) {
    const next = rows[nextIndex];
    if (!next.medal) continue;
    return next.medal === current.medal ? null : current.medal;
  }
  return current.medal;
}

function separatorLineText(index: number): string {
  const medal = medalSeparatorAfter(index);
  return medal ? medalLineText(medal) : '';
}

function medalLineText(medal: 'gold' | 'silver' | 'bronze'): string {
  const lines = board.value?.medalLines;
  if (!lines) return '';
  if (medal === 'gold') return `金牌线 · 前 ${lines.gold} 名`;
  if (medal === 'silver') return `银牌线 · 前 ${lines.silver} 名`;
  return `铜牌线 · 前 ${lines.bronze} 名`;
}

function scrollToOwn() {
  document.getElementById('vp-own-row')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function medalClass(medal: 'gold' | 'silver' | 'bronze' | null): string {
  return medal ? `medal-${medal}` : '';
}

function typeClass(type: string): string {
  const classes: Record<string, string> = {
    ICPC: 'is-icpc',
    CCPC: 'is-ccpc',
    邀请赛: 'is-invitational',
    省赛: 'is-provincial',
    女赛: 'is-ladies',
    校赛: 'is-school',
    other: 'is-other'
  };
  return classes[type] ?? 'is-other';
}

/** 根据正式排名和奖牌线判断卡片奖牌等级；没有奖牌则保持默认白色卡片 */
function recordMedal(record: VpRecord): 'gold' | 'silver' | 'bronze' | null {
  if (isUnparticipated(record)) return null;
  const info = infoFor(record);
  const rank = info.officialRank ?? record.rank;
  if (!rank) return null;
  const auto = defaultMedalLines(info.officialTeams ?? record.total_teams ?? 1);
  const goldLine = record.gold_line ?? auto.gold;
  const silverLine = record.silver_line ?? auto.silver;
  const bronzeLine = record.bronze_line ?? auto.bronze;
  if (rank <= goldLine) return 'gold';
  if (rank <= silverLine) return 'silver';
  if (rank <= bronzeLine) return 'bronze';
  return null;
}

function cardClass(record: VpRecord): string[] {
  const classes = ['vp-card'];
  if (isUnparticipated(record)) {
    classes.push('is-unparticipated');
    return classes;
  }
  const medal = recordMedal(record);
  if (medal) classes.push(`medal-${medal}`);
  const officialRank = infoFor(record).officialRank;
  if (officialRank && officialRank <= 3) classes.push(`top-${officialRank}`);
  return classes;
}

function participationClass(record: VpRecord): string {
  return `vp-participation is-${contestTypeOf(record)}`;
}
</script>

<template>
  <div class="wrap ws-page">
    <div v-if="!configured" class="ws-notice">
      尚未配置 Supabase。请在项目根目录的 <code>.env.local</code> 里填写
      <code>PUBLIC_SUPABASE_URL</code> 和 <code>PUBLIC_SUPABASE_ANON_KEY</code>，然后重启开发服务器。
    </div>

    <template v-else>
      <!-- 列表 -->
      <template v-if="!detailId">
        <div class="ws-toolbar">
          <p class="ws-summary">{{ records.length }} 条比赛记录</p>
          <div class="ws-toolbar-right">
            <a class="btn btn--sm" :href="withBase('/vp/ability/')">能力图 →</a>
            <span v-if="!isOwner" class="ws-guest-hint">游客模式 · 登录后可创建/删除记录</span>
            <button v-else class="btn btn--primary btn--sm" type="button" @click="openImport">+ 导入 / 新建记录</button>
          </div>
        </div>

        <div v-if="!loading && records.length > 0" class="vp-list-filters">
          <input
            v-model="recordSearch"
            class="ws-input vp-list-search"
            type="search"
            placeholder="搜索比赛名称"
            aria-label="搜索比赛名称"
          />
          <div class="vp-type-filter" role="group" aria-label="按参赛类型筛选">
            <button
              v-for="option in recordTypeOptions"
              :key="option.id"
              class="vp-type-filter__button"
              :class="{ 'is-active': recordTypeFilter === option.id }"
              type="button"
              @click="recordTypeFilter = option.id"
            >{{ option.label }}</button>
          </div>
          <span v-if="recordSearch.trim() || recordTypeFilter !== 'all'" class="vp-filter-count">
            {{ filteredRecords.length }} / {{ records.length }}
          </span>
        </div>

        <div v-if="loading" class="ws-loading">加载中…</div>
        <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>
        <div v-else-if="records.length === 0" class="ws-empty">
          <strong>还没有比赛记录</strong>
          {{ isOwner ? '点击右上角导入 .srk.json；也可以再附 .vp-session.json 或之后选择参赛队伍。' : '站主还没有添加比赛记录。' }}
        </div>
        <div v-else-if="filteredRecords.length === 0" class="ws-empty">
          <strong>没有匹配的比赛</strong>
          换一个比赛名称，或者切换参赛类型。
        </div>

        <div v-else class="vp-list">
          <article v-for="record in filteredRecords" :key="record.id" :class="cardClass(record)">
            <div class="vp-card-head">
              <span class="vp-type" :class="typeClass(record.contest_type)">{{ contestTypeLabel(record.contest_type) }}</span>
              <span class="vp-participation" :class="`is-${contestTypeOf(record)}`">{{ participationLabelOf(record) }}</span>
              <span v-if="record.contest_date" class="vp-date">比赛 {{ formatDate(record.contest_date) }}</span>
              <span v-if="contestTypeOf(record) === 'vp'" class="vp-date vp-date--vp">VP {{ formatVpDate(record) }}</span>
            </div>
            <button class="vp-card-title" type="button" @click="openRecord(record.id)">{{ record.contest_name }}</button>
            <p v-if="record.team_name" class="vp-card-team">
              {{ record.team_name }}<span v-if="record.team_org"> · {{ record.team_org }}</span>
            </p>
            <div class="vp-card-stats">
              <div class="vp-card-stats__row">
                <span>总 <strong>{{ isUnparticipated(record) ? 'N/A' : `#${infoFor(record).totalRank ?? '—'}` }}</strong><template v-if="!isUnparticipated(record)"> / {{ infoFor(record).totalTeams ?? '—' }}</template></span>
                <span>
                  正式
                  <strong>{{ isUnparticipated(record) ? 'N/A' : infoFor(record).officialRank ? `#${infoFor(record).officialRank}` : '—' }}</strong>
                  <template v-if="!isUnparticipated(record) && infoFor(record).officialTeams"> / {{ infoFor(record).officialTeams }}</template>
                </span>
                <span>表现 <strong :class="performanceClass(performanceFor(record))">{{ isUnparticipated(record) ? '—' : formatPerformance(performanceFor(record)) }}</strong></span>
              </div>
              <div v-if="!isUnparticipated(record)" class="vp-card-stats__row">
                <span><strong>{{ solvedFor(record) ?? '—' }}</strong> / {{ record.total_problems ?? '—' }} 题</span>
                <span>罚时 <strong>{{ formatPenalty(penaltyFor(record)) }}</strong></span>
              </div>
            </div>
            <p v-if="record.notes" class="vp-card-notes">{{ record.notes }}</p>
            <div class="vp-card-foot">
              <a v-if="record.contest_url" class="vp-link" :href="record.contest_url" target="_blank" rel="noopener noreferrer" @click.stop>比赛链接 ↗</a>
              <span v-else class="ws-muted">未附比赛链接</span>
              <div v-if="isOwner" class="vp-card-actions">
                <button class="btn btn--sm" type="button" @click.stop="openEdit(record)">编辑</button>
                <button class="btn btn--sm ws-danger-text" type="button" @click.stop="deleteRecord(record)">删除</button>
              </div>
            </div>
          </article>
        </div>
      </template>

      <!-- 详情 -->
      <template v-else>
        <div class="vp-detail-top">
          <button class="btn btn--sm" type="button" @click="backToList">← 返回记录列表</button>
          <div v-if="isOwner && detailRecord" class="vp-detail-actions">
            <button
              v-if="!detailRecord.raw_session && board"
              class="btn btn--sm"
              type="button"
              @click="openTeamPicker"
            >{{ detailParticipationType === 'onsite' ? '更换参赛队伍' : '选择参赛队伍' }}</button>
            <button class="btn btn--sm" type="button" @click="openEdit(detailRecord)">编辑记录</button>
            <button class="btn btn--sm ws-danger-text" type="button" @click="deleteRecord(detailRecord)">删除记录</button>
          </div>
        </div>

        <div v-if="detailLoading" class="ws-loading">加载榜单中…</div>
        <div v-else-if="detailError" class="ws-error">加载失败：{{ detailError }}</div>
        <div v-else-if="!detailRecord" class="ws-empty">记录不存在或已被删除。</div>

        <template v-else>
          <header class="vp-detail-head">
            <div class="vp-detail-title">
              <span class="vp-type" :class="typeClass(detailRecord.contest_type)">{{ contestTypeLabel(detailRecord.contest_type) }}</span>
              <h2>{{ detailRecord.contest_name }}</h2>
              <p class="vp-detail-meta">
                <span class="vp-participation" :class="`is-${detailParticipationType}`">{{ participationLabel(detailParticipationType) }}</span>
                <span v-if="detailRecord.contest_date">比赛 {{ formatDate(detailRecord.contest_date) }}</span>
                <span v-if="detailParticipationType === 'vp'" class="vp-detail-vp-time">VP {{ formatVpDate(detailRecord) }}</span>
                <span v-if="displayTeamName">{{ displayTeamName }}<template v-if="displayTeamOrg"> · {{ displayTeamOrg }}</template></span>
                <a v-if="detailRecord.contest_url" :href="detailRecord.contest_url" target="_blank" rel="noopener noreferrer">比赛链接 ↗</a>
              </p>
            </div>
          </header>

          <div class="vp-summary">
            <div class="vp-summary-item">
              <span>总排名</span>
              <strong>{{ detailParticipationType === 'none' ? 'N/A' : `#${displayRank ?? '—'} / ${displayTotalTeams ?? '—'}` }}</strong>
            </div>
            <div class="vp-summary-item">
              <span>正式排名</span>
              <strong>{{ detailParticipationType === 'none' ? 'N/A' : displayOfficialRank ? `#${displayOfficialRank} / ${displayOfficialTeams ?? '—'}` : '—' }}</strong>
            </div>
            <div class="vp-summary-item">
              <span>表现分</span>
              <strong :class="performanceClass(detailPerformance)">{{ detailParticipationType === 'none' ? 'N/A' : formatPerformance(detailPerformance) }}</strong>
            </div>
            <div class="vp-summary-item">
              <span>通过</span>
              <strong>{{ detailParticipationType === 'none' ? 'N/A' : `${displaySolved ?? '—'} / ${displayTotalProblems ?? '—'} 题` }}</strong>
            </div>
            <div class="vp-summary-item">
              <span>罚时</span>
              <strong>{{ detailParticipationType === 'none' ? 'N/A' : formatPenalty(displayPenalty) }}</strong>
            </div>
            <div class="vp-summary-item">
              <span>奖牌线</span>
              <strong class="vp-summary-lines">
                {{ displayMedalLines.gold }} / {{ displayMedalLines.silver }} / {{ displayMedalLines.bronze }}
              </strong>
            </div>
          </div>

          <section v-if="detailAbilityProblems.length" class="vp-problem-meta">
            <div class="vp-problem-meta__head">
              <h3>题目难度与类型</h3>
            </div>
            <div class="vp-problem-meta__grid">
              <div
                v-for="problem in detailAbilityProblems"
                :key="problem.alias"
                class="vp-problem-meta__item"
                :class="`is-${problem.outcome}`"
                :title="problem.outcome === 'solved' ? '已通过' : problem.outcome === 'failed' ? '尝试但未通过' : '未提交'"
              >
                <span class="vp-problem-meta__alias">{{ problem.alias }}</span>
                <strong class="vp-problem-meta__title" :title="problem.title">{{ problem.title }}</strong>
                <span class="vp-problem-meta__tags">
                  <span v-for="label in problem.dimensionLabels" :key="label" class="vp-problem-meta__tag">{{ label }}</span>
                </span>
                <span class="vp-problem-meta__difficulty">{{ problem.difficulty }}</span>
              </div>
            </div>
          </section>

          <div v-if="isOwner" class="vp-medal-editor">
            <span class="vp-medal-editor__label">奖牌线（默认前 10% / 30% / 60%，可手动覆盖）</span>
            <label>金 <input v-model="medalDraft.gold" class="ws-input ws-input--tiny" type="number" min="1" :placeholder="String(autoLineValues.gold)" /></label>
            <label>银 <input v-model="medalDraft.silver" class="ws-input ws-input--tiny" type="number" min="1" :placeholder="String(autoLineValues.silver)" /></label>
            <label>铜 <input v-model="medalDraft.bronze" class="ws-input ws-input--tiny" type="number" min="1" :placeholder="String(autoLineValues.bronze)" /></label>
            <button class="btn btn--sm" type="button" :disabled="savingMedal" @click="saveMedalLines('manual')">保存覆盖</button>
            <button class="btn btn--sm" type="button" :disabled="savingMedal" @click="saveMedalLines('auto')">恢复自动</button>
          </div>

          <section v-if="board" class="vp-board">
            <div class="vp-board-head">
              <div>
                <h3>最终榜单</h3>
                <p class="ws-muted">
                  仅最终榜单，不做回放。共 {{ board.totalTeams }} 支队伍（正式 {{ board.officialTeams }} 支）；
                  打星队伍不参与奖牌，奖牌线按正式队伍排名计算。
                </p>
              </div>
              <div class="vp-board-tools">
                <input
                  v-model="boardSearch"
                  class="ws-input vp-board-search"
                  type="search"
                  placeholder="筛选队名 / 学校 / 队员"
                  aria-label="筛选队伍"
                />
                <span v-if="boardSearch.trim()" class="vp-board-count">{{ filteredBoardRows.length }} 支</span>
                <button v-if="board.ownRow" class="btn btn--sm" type="button" @click="scrollToOwn">定位我的队伍</button>
              </div>
            </div>

            <div class="vp-table-scroll">
              <table class="vp-table">
                <thead>
                  <tr>
                    <th class="vp-col-rank">#</th>
                    <th class="vp-col-team">队伍</th>
                    <th v-if="detailAbilityFile" class="vp-col-performance">表现</th>
                    <th class="vp-col-score">过题 / 罚时</th>
                    <th v-for="problem in board.problems" :key="problem.alias" class="vp-col-problem" :title="problem.title">
                      {{ problem.alias }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="row in filteredBoardRows" :key="`${row.rank}-${row.name}-${boardRowIndex(row)}`">
                    <tr
                      :id="row.own ? 'vp-own-row' : undefined"
                      class="vp-row"
                      :class="[
                        { 'is-own': row.own, 'is-unofficial': !row.official },
                        row.medal ? 'medal-' + row.medal : ''
                      ]"
                    >
                      <td
                        class="vp-rank"
                        :title="row.officialRank ? `正式排名：第 ${row.officialRank} 名` : '打星队伍（不参与奖牌）'"
                      >
                        <span v-if="row.medal" class="vp-medal-dot" :class="medalClass(row.medal)" :title="medalLabel(row.medal)"></span>
                        {{ row.rank }}
                      </td>
                      <td class="vp-team">
                        <div class="vp-team-name">
                          {{ row.name }}
                          <span v-if="row.own" class="vp-you">YOU</span>
                          <span v-if="!row.official" class="vp-unofficial">打星</span>
                        </div>
                        <div class="vp-team-org">{{ row.organization }}</div>
                        <div v-if="row.members.length > 0" class="vp-team-members">{{ row.members.join('、') }}</div>
                      </td>
                      <td v-if="detailAbilityFile" class="vp-performance">
                        <strong :class="performanceClass(rowPerformance(boardRowIndex(row)))">{{ formatPerformance(rowPerformance(boardRowIndex(row))) }}</strong>
                      </td>
                      <td class="vp-score">
                        <strong>{{ row.solved }}</strong>
                        <span>{{ row.penalty }}</span>
                      </td>
                      <td
                        v-for="(cell, cellIndex) in row.cells"
                        :key="cellIndex"
                        class="vp-problem"
                        :class="cell.solved ? 'is-solved' : cell.result ? 'is-failed' : 'is-empty'"
                        :title="cellTitle(cellIndex)"
                      >
                        <template v-if="cell.solved">
                          <strong>{{ cellText(cell.timeSeconds) }}</strong>
                          <span v-if="cell.tries > 1">+{{ cell.tries - 1 }}</span>
                        </template>
                        <template v-else-if="cell.result">{{ triesText(cell) }}</template>
                      </td>
                    </tr>
                    <tr v-if="medalSeparatorAfter(boardRowIndex(row))" class="vp-medal-separator">
                      <td :colspan="(detailAbilityFile ? 4 : 3) + board.problems.length">
                        <span class="vp-medal-separator__line" :class="medalClass(medalSeparatorAfter(boardRowIndex(row)))"></span>
                        {{ separatorLineText(boardRowIndex(row)) }}
                      </td>
                    </tr>
                  </template>
                  <tr v-if="filteredBoardRows.length === 0">
                    <td :colspan="(detailAbilityFile ? 4 : 3) + board.problems.length" class="vp-table-empty">没有匹配的队伍</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
          <div v-else class="ws-empty">
            <strong>这条记录没有榜单数据</strong>
            创建时没有导入 .srk.json，只保留了手动填写的比赛信息。
          </div>
        </template>
      </template>
    </template>

    <!-- 新建/编辑记录 -->
    <div v-if="recordModalOpen" class="ws-modal-backdrop" @click.self="closeRecordModal">
      <div class="ws-modal ws-modal--wide" role="dialog" aria-modal="true" @dragover.prevent @drop.prevent="onDropFiles">
        <div class="ws-modal-head">
          <h2>{{ editingId ? '编辑比赛记录' : '导入 / 新建比赛记录' }}</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="closeRecordModal">×</button>
        </div>
        <form @submit.prevent="saveRecord">
          <div class="ws-modal-body">
            <template v-if="!editingId">
              <div class="vp-import-files vp-import-files--three">
                <label
                  class="vp-file-box"
                  :class="{ 'is-dragging': dragTarget === 'srk' }"
                  @dragenter.prevent="onDragOver('srk')"
                  @dragover.prevent="onDragOver('srk')"
                  @dragleave.prevent="dragTarget = ''"
                  @drop.prevent.stop="onDropFiles"
                >
                  <span class="vp-file-box__label">① .srk.json（必选，用于生成榜单）</span>
                  <input type="file" accept=".json,application/json" :disabled="readingFile" @change="onFileInput" />
                  <em>{{ srkName || '点击选择，或把 .srk.json 拖到这里' }}</em>
                </label>
                <label
                  class="vp-file-box"
                  :class="{ 'is-dragging': dragTarget === 'session' }"
                  @dragenter.prevent="onDragOver('session')"
                  @dragover.prevent="onDragOver('session')"
                  @dragleave.prevent="dragTarget = ''"
                  @drop.prevent.stop="onDropFiles"
                >
                  <span class="vp-file-box__label">② .vp-session.json（可选，加入自己的 VP 队伍）</span>
                  <input type="file" accept=".json,application/json" :disabled="readingFile" @change="onFileInput" />
                  <em>{{ sessionName || '点击选择，或把 .vp-session.json 拖到这里' }}</em>
                </label>
                <label
                  class="vp-file-box"
                  :class="{ 'is-dragging': dragTarget === 'ability' }"
                  @dragenter.prevent="onDragOver('ability')"
                  @dragover.prevent="onDragOver('ability')"
                  @dragleave.prevent="dragTarget = ''"
                  @drop.prevent.stop="onDropFiles"
                >
                  <span class="vp-file-box__label">③ .vp-ability.json（可选，用于能力图）</span>
                  <input type="file" accept=".json,application/json" :disabled="readingFile" @change="onFileInput" />
                  <em>{{ abilityName || '点击选择，或把能力元数据拖到这里' }}</em>
                </label>
              </div>
              <p v-if="importPreview" class="vp-import-preview">
                已读取：{{ importPreview.contestName }} · {{ importPreview.totalProblems }} 题 · {{ importPreview.totalTeams }} 支队伍
                <template v-if="importPreview.ownRow">
                  · 你的队伍第 {{ importPreview.ownRow.rank }} 名（{{ importPreview.ownRow.solved }} 题 / 罚时 {{ importPreview.ownRow.penalty }}）
                </template>
              </p>
              <p v-else-if="sessionRaw && !srkRaw" class="ws-hint">
                已读取 .vp-session.json，继续选择或拖入 .srk.json 后会自动计算排名与奖牌线。
              </p>
              <p v-else class="ws-hint">不导入文件也可以，直接手动填写下面信息即可创建记录；三个文件可以任意顺序拖入。</p>
            </template>
            <div v-if="editingId" class="vp-import-files" :class="{ 'vp-import-files--single': editingHasSession }">
              <label
                v-if="!editingHasSession"
                class="vp-file-box"
                :class="{ 'is-dragging': dragTarget === 'session' }"
                @dragenter.prevent="onDragOver('session')"
                @dragover.prevent="onDragOver('session')"
                @dragleave.prevent="dragTarget = ''"
                @drop.prevent.stop="onDropFiles"
              >
                <span class="vp-file-box__label">补充 .vp-session.json（可选，转为已 VP）</span>
                <input type="file" accept=".json,application/json" :disabled="readingFile" @change="onFileInput" />
                <em>{{ sessionName || '点击选择，或把 .vp-session.json 拖到这里' }}</em>
              </label>
              <label
                class="vp-file-box"
                :class="{ 'is-dragging': dragTarget === 'ability' }"
                @dragenter.prevent="onDragOver('ability')"
                @dragover.prevent="onDragOver('ability')"
                @dragleave.prevent="dragTarget = ''"
                @drop.prevent.stop="onDropFiles"
              >
                <span class="vp-file-box__label">能力元数据 .vp-ability.json（可选，添加或替换）</span>
                <input type="file" accept=".json,application/json" :disabled="readingFile" @change="onFileInput" />
                <em>{{ abilityName || (existingAbility ? '已有能力元数据；拖入新文件可覆盖' : '点击选择，或把 .vp-ability.json 拖到这里') }}</em>
              </label>
            </div>
            <p v-if="abilityError" class="ws-error">{{ abilityError }}</p>
            <p v-else-if="abilityPreview" class="vp-import-preview">
              已读取能力元数据：{{ abilityPreview.problemCount }} 题 · {{ abilityPreview.dimensionCount }} 个维度
              <template v-if="abilityCoverage"> · {{ abilityCoverage }}</template>
            </p>
            <p v-else-if="editingId && existingAbility" class="ws-hint">
              这条记录已有能力元数据；不重新导入则保持不变。
            </p>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="vp-name">比赛名 *</label>
                <input id="vp-name" v-model="draft.contestName" class="ws-input" maxlength="160" required placeholder="例如：2025 CCPC 女生专场" />
              </div>
              <div class="ws-field">
                <label for="vp-type">比赛类型</label>
                <select id="vp-type" v-model="draft.contestType" class="ws-select">
                  <option v-for="option in CONTEST_TYPE_OPTIONS" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </option>
                </select>
              </div>
            </div>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="vp-date">比赛日期</label>
                <input id="vp-date" v-model="draft.contestDate" class="ws-input" type="date" />
              </div>
              <div class="ws-field">
                <label for="vp-url">比赛链接（可选）</label>
                <input id="vp-url" v-model="draft.contestUrl" class="ws-input" placeholder="https://..." />
              </div>
            </div>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="vp-team">我的队名</label>
                <input id="vp-team" v-model="draft.teamName" class="ws-input" maxlength="80" />
              </div>
              <div class="ws-field">
                <label for="vp-org">学校 / 组织</label>
                <input id="vp-org" v-model="draft.teamOrg" class="ws-input" maxlength="80" />
              </div>
            </div>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="vp-rank">排名</label>
                <input id="vp-rank" v-model="draft.rank" class="ws-input" type="number" min="1" />
              </div>
              <div class="ws-field">
                <label for="vp-total-teams">总队伍数</label>
                <input id="vp-total-teams" v-model="draft.totalTeams" class="ws-input" type="number" min="1" />
              </div>
              <div class="ws-field">
                <label for="vp-solved">通过数</label>
                <input id="vp-solved" v-model="draft.solved" class="ws-input" type="number" min="0" />
              </div>
              <div class="ws-field">
                <label for="vp-total-problems">总题数</label>
                <input id="vp-total-problems" v-model="draft.totalProblems" class="ws-input" type="number" min="1" />
              </div>
            </div>

            <div class="ws-field-row">
              <div class="ws-field">
                <label for="vp-penalty">罚时（分钟）</label>
                <input id="vp-penalty" v-model="draft.penalty" class="ws-input" type="number" min="0" step="1" />
              </div>
              <div class="ws-field">
                <label for="vp-gold">金牌线（留空自动）</label>
                <input id="vp-gold" v-model="draft.goldLine" class="ws-input" type="number" min="1" />
              </div>
              <div class="ws-field">
                <label for="vp-silver">银牌线</label>
                <input id="vp-silver" v-model="draft.silverLine" class="ws-input" type="number" min="1" />
              </div>
              <div class="ws-field">
                <label for="vp-bronze">铜牌线</label>
                <input id="vp-bronze" v-model="draft.bronzeLine" class="ws-input" type="number" min="1" />
              </div>
            </div>

            <div class="ws-field">
              <label for="vp-notes">备注（可选）</label>
              <textarea id="vp-notes" v-model="draft.notes" class="ws-textarea" rows="2" maxlength="5000"></textarea>
            </div>

            <p v-if="recordError" class="ws-error">{{ recordError }}</p>
          </div>
          <div class="ws-modal-foot">
            <button class="btn" type="button" @click="closeRecordModal">取消</button>
            <button class="btn btn--primary" type="submit" :disabled="savingRecord || readingFile">
              {{ savingRecord ? '保存中…' : '保存' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <div v-if="pickerOpen" class="ws-modal-backdrop" @click.self="pickerOpen = false">
      <div class="ws-modal ws-modal--wide" role="dialog" aria-modal="true">
        <div class="ws-modal-head">
          <h2>选择我的参赛队伍</h2>
          <button class="ws-modal-close" type="button" aria-label="关闭" @click="pickerOpen = false">×</button>
        </div>
        <div class="ws-modal-body">
          <p class="ws-hint">从本场 srk 榜单中找到你实际参加比赛时的队伍，选中后这场比赛会记为「已参加」。</p>
          <input v-model="pickerSearch" class="ws-input" type="search" placeholder="搜索队名 / 学校 / 队员" />
          <div class="vp-team-picker">
            <button
              v-for="item in pickerRows"
              :key="item.index"
              class="vp-team-picker__row"
              :class="{ 'is-selected': detailRecord?.selected_team_index === item.index }"
              type="button"
              :disabled="pickerSaving"
              @click="chooseTeam(item.index)"
            >
              <span class="vp-team-picker__rank">#{{ item.row.rank }}</span>
              <span class="vp-team-picker__name">
                {{ item.row.name }}
                <small>{{ item.row.organization }}</small>
              </span>
              <span class="vp-team-picker__score">{{ item.row.solved }} 题 · {{ item.row.penalty }} 罚时</span>
            </button>
          </div>
          <p v-if="pickerError" class="ws-error">{{ pickerError }}</p>
        </div>
      </div>
    </div>

    <div v-if="toast" class="ws-toast">{{ toast }}</div>
  </div>
</template>
