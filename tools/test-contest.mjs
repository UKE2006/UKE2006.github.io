/**
 * 比赛参与类型自测
 * 用法：node tools/test-contest.mjs
 */

import {
  buildContestBoard,
  participationTypeOf,
  syntheticSessionFromRow
} from '../src/lib/contest.ts';
import { computeSessionStats } from '../src/lib/vp.ts';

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

const srk = {
  type: 'general',
  contest: { title: '测试赛' },
  problems: [{ alias: 'A', title: 'A' }, { alias: 'B', title: 'B' }],
  rows: [
    {
      user: { name: '我的队伍', organization: 'SEU', official: true },
      score: { value: 1, time: [30, 'min'] },
      statuses: [
        { result: 'AC', tries: 2, time: [600, 's'] },
        { result: 'WA', tries: 3 }
      ]
    },
    {
      user: { name: '另一队', organization: 'PKU', official: true },
      score: { value: 0, time: [0, 'min'] },
      statuses: [{ result: null }, { result: null }]
    }
  ]
};
const record = {
  raw_srk: srk,
  raw_session: null,
  selected_team_index: null,
  gold_line: null,
  silver_line: null,
  bronze_line: null
};

check('没有参赛记录 → 未参加', participationTypeOf(record) === 'none');
check('有 vp-session → 已VP', participationTypeOf({ ...record, raw_session: {} }) === 'vp');
check(
  '选中榜单队伍 → 已参加',
  participationTypeOf({ ...record, selected_team_index: 0 }) === 'onsite'
);

const onsite = { ...record, selected_team_index: 0 };
const board = buildContestBoard(onsite);
check('已参加榜单能构建', board != null, String(board?.rows.length));
check(
  '选中行成为自己的队伍',
  board?.ownRow?.name === '我的队伍' && board?.ownRow?.rank === 1,
  JSON.stringify({ own: board?.ownRow?.name, rank: board?.ownRow?.rank })
);
check('未参加不会标记 own', buildContestBoard(record)?.ownRow == null);

const session = syntheticSessionFromRow(board, board.ownRow);
const stats = computeSessionStats(session);
check('合成 session 过题数正确', stats.solved === 1, String(stats.solved));
check(
  '合成 session 罚时正确',
  stats.penalty === 30,
  JSON.stringify({ penalty: stats.penalty })
);

console.log(`\n===== 比赛参与类型：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail ? 1 : 0);
