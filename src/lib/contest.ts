import { buildScoreboard } from './vp.ts';
import type { VpScoreboard, VpScoreboardRow } from './vp.ts';

export type ParticipationType = 'none' | 'vp' | 'onsite';

export interface ContestRecordLike {
  raw_session?: unknown;
  raw_srk?: unknown;
  selected_team_index?: number | null;
}

export function participationTypeOf(record: ContestRecordLike): ParticipationType {
  if (record.raw_session != null) return 'vp';
  if (record.selected_team_index != null) return 'onsite';
  return 'none';
}

export function participationLabel(type: ParticipationType): string {
  if (type === 'vp') return '已 VP';
  if (type === 'onsite') return '已参加';
  return '未参加';
}

/** 构建榜单；如果是 onsite，把 selected_team_index 对应的行标成自己的队伍 */
export function buildContestBoard(record: ContestRecordLike): VpScoreboard | null {
  let board: VpScoreboard | null;
  try {
    board = buildScoreboard(record);
  } catch {
    return null;
  }
  if (!board) return null;

  if (participationTypeOf(record) === 'onsite') {
    const index = Number(record.selected_team_index);
    if (Number.isInteger(index) && index >= 0 && index < board.rows.length) {
      const row = board.rows[index];
      row.own = true;
      board.ownRow = row;
    }
  }
  return board;
}

export function selectedTeamRow(
  board: VpScoreboard | null,
  record: ContestRecordLike
): VpScoreboardRow | null {
  if (!board || participationTypeOf(record) !== 'onsite') return null;
  const index = Number(record.selected_team_index);
  if (!Number.isInteger(index) || index < 0 || index >= board.rows.length) return null;
  return board.rows[index];
}

/**
 * 把 srk 中选中队伍的成绩合成为一份等价 vp-session，
 * 让已有的能力/表现分算法可以直接复用。
 */
export function syntheticSessionFromRow(board: VpScoreboard, row: VpScoreboardRow): unknown {
  const submissions: Array<Record<string, unknown>> = [];

  board.problems.forEach((problem, index) => {
    const cell = row.cells[index];
    if (!cell) return;
    const acceptedTimeMs = Math.max(0, Math.round((cell.timeSeconds ?? 0) * 1000));

    if (cell.solved) {
      for (let attempt = 1; attempt < cell.tries; attempt += 1) {
        submissions.push({
          problem: problem.alias,
          accepted: false,
          pending: false,
          verdict: 'WA',
          contestTimeMs: Math.max(0, acceptedTimeMs - attempt * 60000)
        });
      }
      submissions.push({
        problem: problem.alias,
        accepted: true,
        pending: false,
        verdict: 'AC',
        contestTimeMs: acceptedTimeMs
      });
    } else {
      for (let attempt = 0; attempt < cell.tries; attempt += 1) {
        submissions.push({
          problem: problem.alias,
          accepted: false,
          pending: false,
          verdict: cell.result || 'WA',
          contestTimeMs: 0
        });
      }
    }
  });

  return {
    app: 'Contest record',
    team: {
      name: row.name,
      organization: row.organization,
      members: row.members
    },
    submissions
  };
}
