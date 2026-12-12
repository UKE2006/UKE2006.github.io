<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';
import { withBase } from '../../utils/url';
import { buildContestBoard, syntheticSessionFromRow } from '../../lib/contest';
import {
  ABILITY_DIMENSIONS,
  ABILITY_INITIAL_RATING,
  ABILITY_K,
  ABILITY_OVERALL_K,
  FAILED_WEIGHT,
  MAX_WRONG_ATTEMPT_PENALTY,
  SOLVED_WEIGHT,
  UNATTEMPTED_WEIGHT,
  abilityRatingTier,
  computeAbilityHistory,
  dimensionLabel,
  vpTimestampOf,
  type AbilityDimensionId
} from '../../lib/ability';

interface AbilityRecordRow {
  id: string;
  contest_name: string;
  contest_date: string | null;
  created_at: string;
  problem_meta: unknown;
  raw_session: unknown;
  raw_srk: unknown;
  selected_team_index: number | null;
}

const configured = isSupabaseConfigured;
const loading = ref(true);
const loadError = ref('');
const rows = ref<AbilityRecordRow[]>([]);

const history = computed(() => {
  const inputs = rows.value
    .filter((row) => {
      if (!row.problem_meta) return false;
      return row.raw_session != null || row.selected_team_index != null;
    })
    .map((row) => {
      let session = row.raw_session;
      let vpAt = vpTimestampOf(row.raw_session, row.created_at);
      let rawSrk = row.raw_srk;

      if (session == null && row.selected_team_index != null) {
        const board = buildContestBoard(row);
        const selectedRow = board?.rows[row.selected_team_index];
        if (!board || !selectedRow) return null;
        session = syntheticSessionFromRow(board, selectedRow);
        rawSrk = board.rows.length > 0 ? row.raw_srk : null;
        vpAt = row.contest_date ?? row.created_at;
      }
      if (session == null) return null;

      return {
        recordId: row.id,
        contestName: row.contest_name,
        contestDate: null,
        createdAt: row.created_at,
        vpAt,
        meta: row.problem_meta,
        session,
        rawSrk
      };
    })
    .filter((item): item is NonNullable<typeof item> => item != null);
  return computeAbilityHistory(inputs);
});

const latestSnapshot = computed(() => history.value.snapshots[history.value.snapshots.length - 1] ?? null);
const coveredCount = computed(() => history.value.snapshots.length);
const overallDelta = computed(() => {
  const snapshots = history.value.snapshots;
  if (snapshots.length === 0) return 0;
  if (snapshots.length === 1) {
    return snapshots[0].overall - ABILITY_INITIAL_RATING;
  }
  return snapshots[snapshots.length - 1].overall - snapshots[snapshots.length - 2].overall;
});

const dimensions = ABILITY_DIMENSIONS;
const RADAR = { width: 560, height: 520, cx: 280, cy: 260, radius: 145, labelRadius: 200 };

const radarDomain = computed(() => {
  const values = Object.values(history.value.current);
  let min = Math.min(1400, Math.min(...values) - 80);
  let max = Math.max(1700, Math.max(...values) + 80);
  min = Math.floor(min / 50) * 50;
  max = Math.ceil(max / 50) * 50;
  return { min, max };
});

function polar(index: number, radius: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (Math.PI * 2 * index) / dimensions.length;
  return {
    x: RADAR.cx + Math.cos(angle) * radius,
    y: RADAR.cy + Math.sin(angle) * radius
  };
}

function radarPoint(index: number, value: number, radius = RADAR.radius): { x: number; y: number } {
  const ratio = Math.max(0, Math.min(1, (value - radarDomain.value.min) / (radarDomain.value.max - radarDomain.value.min)));
  return polar(index, radius * ratio);
}

const radarPolygon = computed(() =>
  dimensions
    .map((dimension, index) => {
      const point = radarPoint(index, history.value.current[dimension.id]);
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    })
    .join(' ')
);

const radarGrid = computed(() =>
  [0.25, 0.5, 0.75, 1].map((level) => {
    const value = radarDomain.value.min + (radarDomain.value.max - radarDomain.value.min) * level;
    return dimensions
      .map((_, index) => {
        const point = radarPoint(index, value);
        return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
      })
      .join(' ');
  })
);

const radarAxes = computed(() =>
  dimensions.map((dimension, index) => {
    const point = polar(index, RADAR.radius);
    return {
      id: dimension.id,
      x: point.x.toFixed(1),
      y: point.y.toFixed(1),
      x2: RADAR.cx.toFixed(1),
      y2: RADAR.cy.toFixed(1)
    };
  })
);

const radarLabels = computed(() =>
  dimensions.map((dimension, index) => {
    const point = polar(index, RADAR.labelRadius);
    const cos = Math.cos(-Math.PI / 2 + (Math.PI * 2 * index) / dimensions.length);
    const anchor = cos > 0.35 ? 'start' : cos < -0.35 ? 'end' : 'middle';
    return {
      id: dimension.id,
      label: dimension.label,
      x: point.x.toFixed(1),
      y: Number(point.y.toFixed(1)),
      anchor,
      value: history.value.current[dimension.id],
      delta: history.value.latestDeltas[dimension.id] ?? 0
    };
  })
);

const radarDots = computed(() =>
  dimensions.map((dimension, index) => {
    const point = radarPoint(index, history.value.current[dimension.id]);
    return { x: point.x.toFixed(1), y: point.y.toFixed(1), id: dimension.id };
  })
);

const radarHover = ref<{
  id: AbilityDimensionId;
  label: string;
  value: number;
  delta: number;
  x: number;
  y: number;
} | null>(null);

function showRadarHover(id: AbilityDimensionId) {
  const index = dimensions.findIndex((dimension) => dimension.id === id);
  if (index < 0) return;
  const point = radarPoint(index, history.value.current[id]);
  radarHover.value = {
    id,
    label: dimensionLabel(id),
    value: history.value.current[id],
    delta: history.value.latestDeltas[id] ?? 0,
    x: point.x,
    y: point.y
  };
}

function hideRadarHover() {
  radarHover.value = null;
}

/** 鼠标在雷达图任意位置移动时，按最近的角度显示对应维度 */
function handleRadarMove(event: MouseEvent) {
  const svg = event.currentTarget as SVGSVGElement | null;
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = ((event.clientX - rect.left) / rect.width) * RADAR.width;
  const y = ((event.clientY - rect.top) / rect.height) * RADAR.height;
  const dx = x - RADAR.cx;
  const dy = y - RADAR.cy;
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance > RADAR.labelRadius + 24) {
    hideRadarHover();
    return;
  }
  const angle = Math.atan2(dy, dx);
  const step = (Math.PI * 2) / dimensions.length;
  const index = (Math.round((angle + Math.PI / 2) / step) + dimensions.length) % dimensions.length;
  showRadarHover(dimensions[index].id);
}

const selectedDimension = ref<'overall' | AbilityDimensionId>('overall');
const trendOptions = [
  { id: 'overall' as const, label: '总 Rating' },
  ...dimensions.map((dimension) => ({ id: dimension.id, label: dimension.label }))
];

const trendChart = computed(() => {
  const snapshots = history.value.snapshots;
  if (snapshots.length === 0) return null;
  const values = snapshots.map((snapshot) =>
    selectedDimension.value === 'overall'
      ? snapshot.overall
      : snapshot.dimensions[selectedDimension.value]
  );
  // 折线图从初始 1500 开始，第一场才能看出相对初始值的涨跌
  const chartValues = [ABILITY_INITIAL_RATING, ...values];
  const width = 680;
  const height = 260;
  const left = 48;
  const right = 24;
  const top = 22;
  const bottom = 38;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;

  let min = Math.min(...chartValues);
  let max = Math.max(...chartValues);
  if (max - min < 100) {
    const middle = (max + min) / 2;
    min = middle - 50;
    max = middle + 50;
  }
  min = Math.floor((min - 20) / 50) * 50;
  max = Math.ceil((max + 20) / 50) * 50;

  const xFor = (index: number) =>
    left + (index / (chartValues.length - 1)) * plotWidth;
  const yFor = (value: number) => top + ((max - value) / (max - min)) * plotHeight;

  const points = chartValues.map((value, index) => {
    if (index === 0) {
      return {
        x: Number(xFor(index).toFixed(1)),
        y: Number(yFor(value).toFixed(1)),
        value,
        date: '',
        name: '初始 Rating',
        performance: null as number | null,
        initial: true
      };
    }
    const snapshot = snapshots[index - 1];
    return {
      x: Number(xFor(index).toFixed(1)),
      y: Number(yFor(value).toFixed(1)),
      value,
      date: snapshot.date,
      name: snapshot.contestName,
      performance: snapshot.performance,
      initial: false
    };
  });
  const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' ');
  const grid = [0, 1, 2, 3, 4].map((index) => {
    const value = min + ((max - min) * index) / 4;
    return { y: Number(yFor(value).toFixed(1)), label: Math.round(value) };
  });
  const labelEvery = Math.max(1, Math.ceil(points.length / 8));

  return {
    width,
    height,
    points,
    path,
    grid,
    xLabels: points.map((point, index) => ({
      x: point.x,
      label: point.initial ? '初始' : point.date.slice(5),
      show: point.initial || index % labelEvery === 0 || index === points.length - 1
    })),
    min,
    max
  };
});

const snapshotRows = computed(() =>
  history.value.snapshots.map((snapshot, index) => {
    const previous = history.value.snapshots[index - 1];
    return {
      ...snapshot,
      overallDelta: previous
        ? snapshot.overall - previous.overall
        : snapshot.overall - ABILITY_INITIAL_RATING
    };
  })
);

const trendHover = ref<{
  x: number;
  y: number;
  date: string;
  name: string;
  value: number;
  performance: number | null;
  delta: number;
  initial: boolean;
  protectedByLevel: boolean;
} | null>(null);

function clearTrendHover() {
  trendHover.value = null;
}

function handleTrendMove(event: MouseEvent) {
  const chart = trendChart.value;
  if (!chart) return;
  const svg = event.currentTarget as SVGSVGElement | null;
  if (!svg) return;
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = ((event.clientX - rect.left) / rect.width) * chart.width;
  const nearest = chart.points.reduce((best, point) =>
    Math.abs(point.x - x) < Math.abs(best.x - x) ? point : best
  );
  const index = chart.points.indexOf(nearest);
  const previous = chart.points[index - 1];
  const snapshot = nearest.initial ? null : history.value.snapshots[index - 1];
  if (!snapshot && !nearest.initial) return;

  const delta = previous ? nearest.value - previous.value : 0;
  trendHover.value = {
    x: nearest.x,
    y: nearest.y,
    date: nearest.date,
    name: nearest.name,
    value: nearest.value,
    performance: nearest.initial ? null : nearest.performance,
    delta,
    initial: nearest.initial,
    protectedByLevel: nearest.initial ? false : Boolean(snapshot?.protectedByLevel)
  };
}

watch(selectedDimension, () => {
  trendHover.value = null;
});

function formatRating(value: number): string {
  return value.toFixed(1);
}

function formatPerformance(value: number): string {
  return String(Math.round(value));
}

function ratingClass(value: number): string {
  return `rating-text is-cf-${abilityRatingTier(value)}`;
}

function formatDelta(value: number): string {
  if (Math.abs(value) < 0.05) return '±0.0';
  return `${value > 0 ? '+' : ''}${value.toFixed(1)}`;
}

async function loadAbility() {
  if (!configured) {
    loading.value = false;
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const { data, error } = await getSupabase()
      .from('vp_records')
      .select('*')
      .order('contest_date', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });
    if (error) throw error;
    rows.value = (data ?? []) as AbilityRecordRow[];
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : String(error);
  } finally {
    loading.value = false;
  }
}

onMounted(loadAbility);
</script>

<template>
  <div class="wrap ws-page">
    <div v-if="!configured" class="ws-notice">
      尚未配置 Supabase，无法读取能力图数据。
    </div>
    <div v-else-if="loading" class="ws-loading">加载中…</div>
    <div v-else-if="loadError" class="ws-error">加载失败：{{ loadError }}</div>

    <template v-else>
      <div class="ability-page-head">
        <div>
          <p class="ws-subtitle">
            由已 VP 或已参加、且带题目元数据的比赛累计而成；未参加的比赛不计入。
          </p>
        </div>
        <a class="btn btn--sm" :href="withBase('/vp/')">← 返回比赛</a>
      </div>

      <div v-if="coveredCount === 0" class="ws-empty ability-empty">
        <strong>还没有能力数据</strong>
        创建 VP 记录时导入 <code>.vp-ability.json</code> 后，这里会生成 13 维能力雷达和趋势图。
        旧记录不会自动补算；如果想补一场，可以在 VP 记录编辑里附加能力文件。
      </div>

      <template v-else>
        <div class="ability-summary">
          <div class="ability-summary__main">
            <span>总 Rating</span>
            <strong :class="ratingClass(history.currentOverall)">{{ formatRating(history.currentOverall) }}</strong>
            <em :class="overallDelta >= 0 ? 'is-up' : 'is-down'">
              {{ formatDelta(overallDelta) }}
            </em>
          </div>
          <div class="ability-summary__item">
            <span>已计入比赛</span>
            <strong>{{ coveredCount }} 场</strong>
          </div>
          <div class="ability-summary__item">
            <span>最近一场</span>
            <strong>{{ latestSnapshot?.contestName ?? '—' }}</strong>
            <small>{{ latestSnapshot?.date ?? '' }}</small>
          </div>
          <div class="ability-summary__item">
            <span>最近表现分</span>
            <strong :class="ratingClass(latestSnapshot?.performance ?? 0)">{{ latestSnapshot ? formatPerformance(latestSnapshot.performance) : '—' }}</strong>
            <small>用于更新总 Rating</small>
          </div>
        </div>

        <div class="ability-overview">
          <section class="ability-card">
            <div class="ability-card__head">
              <h2>能力雷达</h2>
            </div>
            <div class="ability-radar-wrap" @mouseleave="hideRadarHover">
              <svg class="ability-radar" :viewBox="`0 0 ${RADAR.width} ${RADAR.height}`" role="img" aria-label="13 维 VP 能力雷达图" @mousemove="handleRadarMove">
                <polygon v-for="(points, index) in radarGrid" :key="`grid-${index}`" class="ability-radar__grid" :points="points" />
                <line
                  v-for="axis in radarAxes"
                  :key="`axis-${axis.id}`"
                  class="ability-radar__axis"
                  :x1="axis.x"
                  :y1="axis.y"
                  :x2="axis.x2"
                  :y2="axis.y2"
                  @mouseenter="showRadarHover(axis.id)"
                />
                <polygon class="ability-radar__area" :points="radarPolygon" />
                <circle v-for="dot in radarDots" :key="`dot-${dot.id}`" class="ability-radar__dot" :cx="dot.x" :cy="dot.y" r="2.8" />
                <circle
                  v-for="dot in radarDots"
                  :key="`hit-${dot.id}`"
                  class="ability-radar__hit"
                  :cx="dot.x"
                  :cy="dot.y"
                  r="11"
                  @mouseenter="showRadarHover(dot.id)"
                />
                <g
                  v-for="label in radarLabels"
                  :key="`label-${label.id}`"
                  class="ability-radar__label-group"
                  @mouseenter="showRadarHover(label.id)"
                >
                  <text
                    class="ability-radar__label"
                    :x="label.x"
                    :y="label.y"
                    :text-anchor="label.anchor"
                    dominant-baseline="middle"
                  >{{ label.label }}</text>
                  <text
                    class="ability-radar__value"
                    :class="label.value >= 3000 ? '' : ratingClass(label.value)"
                    :fill="label.value >= 3000 ? undefined : 'currentColor'"
                    :x="label.x"
                    :y="label.y + 14"
                    :text-anchor="label.anchor"
                    dominant-baseline="middle"
                  >
                    <template v-if="label.value >= 3000">
                      <tspan class="ability-radar__legendary-first">{{ formatRating(label.value).slice(0, 1) }}</tspan>
                      <tspan class="ability-radar__legendary-rest">{{ formatRating(label.value).slice(1) }}</tspan>
                    </template>
                    <template v-else>{{ formatRating(label.value) }}</template>
                  </text>
                  <text
                    class="ability-radar__delta"
                    :class="label.delta >= 0 ? 'is-up' : 'is-down'"
                    :x="label.x"
                    :y="label.y + 26"
                    :text-anchor="label.anchor"
                    dominant-baseline="middle"
                  >{{ formatDelta(label.delta) }}</text>
                </g>
              </svg>
              <div
                v-if="radarHover"
                class="ability-radar__tooltip"
                :style="{ left: `${(radarHover.x / RADAR.width) * 100}%`, top: `${(radarHover.y / RADAR.height) * 100}%` }"
              >
                <span>{{ radarHover.label }}</span>
                <strong :class="ratingClass(radarHover.value)">{{ formatRating(radarHover.value) }}</strong>
                <em :class="radarHover.delta >= 0 ? 'is-up' : 'is-down'">{{ formatDelta(radarHover.delta) }}</em>
              </div>
            </div>
          </section>

          <section class="ability-card">
            <div class="ability-card__head">
              <h2>能力变化</h2>
              <select v-model="selectedDimension" class="ws-select ability-trend__select" aria-label="选择能力维度">
                <option v-for="option in trendOptions" :key="option.id" :value="option.id">{{ option.label }}</option>
              </select>
            </div>
            <div v-if="trendChart" class="ability-trend">
              <div class="ability-trend-wrap" @mouseleave="clearTrendHover">
                <svg :viewBox="`0 0 ${trendChart.width} ${trendChart.height}`" role="img" aria-label="能力趋势图" @mousemove="handleTrendMove">
                  <g class="ability-trend__grid">
                    <line v-for="line in trendChart.grid" :key="`grid-${line.label}`" x1="48" x2="656" :y1="line.y" :y2="line.y" />
                  </g>
                  <g class="ability-trend__labels">
                    <text v-for="line in trendChart.grid" :key="`ylab-${line.label}`" x="40" :y="line.y + 4" text-anchor="end">{{ line.label }}</text>
                    <text v-for="label in trendChart.xLabels.filter((item) => item.show)" :key="`x-${label.label}`" :x="label.x" y="244" text-anchor="middle">{{ label.label }}</text>
                  </g>
                  <path class="ability-trend__line" :d="trendChart.path" />
                  <g v-for="point in trendChart.points" :key="`${point.x}-${point.y}`">
                    <circle class="ability-trend__point" :cx="point.x" :cy="point.y" r="3.5">
                      <title>{{ point.date }} · {{ point.name }} · {{ formatRating(point.value) }}</title>
                    </circle>
                  </g>
                </svg>
                <div
                  v-if="trendHover"
                  class="ability-trend__tooltip"
                  :style="{ left: `${(trendHover.x / trendChart.width) * 100}%`, top: `${(trendHover.y / trendChart.height) * 100}%` }"
                >
                  <div class="ability-trend__tooltip-line">
                    <span>{{ trendHover.initial ? '初始' : trendHover.date }}</span>
                    <strong :class="ratingClass(trendHover.value)">{{ formatRating(trendHover.value) }}</strong>
                    <em :class="trendHover.delta >= 0 ? 'is-up' : 'is-down'">{{ formatDelta(trendHover.delta) }}</em>
                  </div>
                  <small>{{ trendHover.name }}</small>
                  <small v-if="trendHover.protectedByLevel" class="ability-trend__protected">等级保护 · 总 Rating 不变</small>
                  <small v-if="trendHover.performance != null" class="ability-trend__performance">表现 <strong :class="ratingClass(trendHover.performance)">{{ formatPerformance(trendHover.performance) }}</strong></small>
                </div>
              </div>
              <p class="ability-chart-note">
                {{ selectedDimension === 'overall' ? '总 Rating' : dimensionLabel(selectedDimension) }}当前
                <strong :class="ratingClass(selectedDimension === 'overall' ? history.currentOverall : history.current[selectedDimension])">{{ formatRating(selectedDimension === 'overall' ? history.currentOverall : history.current[selectedDimension]) }}</strong>
              </p>
            </div>
          </section>
        </div>

        <section class="ability-card">
          <div class="ability-card__head">
            <h2>能力变化记录</h2>
          </div>
          <div class="ability-history">
            <a
              v-for="snapshot in snapshotRows.slice().reverse()"
              :key="snapshot.recordId"
              class="ability-history__row"
              :href="withBase('/vp/') + '?id=' + encodeURIComponent(snapshot.recordId)"
              :title="snapshot.protectedByLevel ? '等级保护：本场总 Rating 不变' : '打开这场 VP 详情'"
            >
              <span class="ability-history__date">{{ snapshot.date }}</span>
              <span class="ability-history__name">{{ snapshot.contestName }}</span>
              <span class="ability-history__performance">表现 <strong :class="ratingClass(snapshot.performance)">{{ formatPerformance(snapshot.performance) }}</strong></span>
              <span class="ability-history__solved">{{ snapshot.solved }} 题</span>
              <strong :class="ratingClass(snapshot.overall)">{{ formatRating(snapshot.overall) }}</strong>
              <em :class="snapshot.overallDelta >= 0 ? 'is-up' : 'is-down'">{{ formatDelta(snapshot.overallDelta) }}</em>
            </a>
          </div>
        </section>

        <p class="ability-formula">
          自建评分模型（不是官方 XCPC Rating）：总 Rating 由每场表现分单独更新，K={{ ABILITY_OVERALL_K }}，不设单场上限；
          13 维雷达每维初始 {{ ABILITY_INITIAL_RATING }} 分、K={{ ABILITY_K }}，同样不设单场上限。
          表现分逐题计算后按难度加权汇总（题目权重 1→2.5）；通过题的单题罚时 = 20×错题数 + AC时间，
          与同题正式 AC 队伍的平均罚时比较；惩罚按 k=0.004 × max(0.04×罚时, 超出平均的部分) 计算。
          尝试未过和未提交均为 0，不额外扣分；不直接用总罚时惩罚，避免多做题反被总罚时拖累。只有成功解析
          <code>.vp-ability.json</code> 的比赛参与计算。总 Rating 保护：省赛 ≥ 2200、邀请赛 ≥ 2400、区域赛 ≥ 3200，
          且当前总 Rating 与本场表现分都高于阈值时不变；Final 不设保护。
        </p>
      </template>
    </template>
  </div>
</template>
