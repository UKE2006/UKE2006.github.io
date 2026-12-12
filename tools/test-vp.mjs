/**
 * VP 核心逻辑自测（使用 D:\project 下的示例文件）
 * 用法：node tools/test-vp.mjs
 * 可用环境变量 SRK_FILE / SESSION_FILE 指定其他示例文件。
 */

import fs from 'node:fs';
import {
  buildScoreboard,
  computeSessionStats,
  defaultMedalLines,
  medalLabel,
  parseSession,
  parseSrk,
  summarizeImport
} from '../src/lib/vp.ts';

const SRK_FILE = process.env.SRK_FILE || 'D:/project/ccpc2025ladies.srk.json';
const SESSION_FILE = process.env.SESSION_FILE || 'D:/project/vp-session-2026-11-09.json';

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

if (!fs.existsSync(SRK_FILE)) {
  console.error('找不到示例 srk 文件：' + SRK_FILE);
  process.exit(1);
}
if (!fs.existsSync(SESSION_FILE)) {
  console.error('找不到示例 vp-session 文件：' + SESSION_FILE);
  process.exit(1);
}

const srkRaw = JSON.parse(fs.readFileSync(SRK_FILE, 'utf8'));
const sessionRaw = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));

const parsed = parseSrk(srkRaw);
check('解析比赛名', parsed.contestName.includes('中国大学生程序设计竞赛'), parsed.contestName);
check('推断比赛类型为 CCPC', parsed.contestType === 'CCPC', parsed.contestType);
check('比赛日期', parsed.contestDate === '2025-10-26', parsed.contestDate);
check('题目数 12', parsed.problems.length === 12, String(parsed.problems.length));
check('队伍数 194', parsed.rows.length === 194, String(parsed.rows.length));
check('比赛链接存在', String(parsed.contestUrl).includes('pintia'), String(parsed.contestUrl));

const stats = computeSessionStats(parseSession(sessionRaw));
check('自己的队伍名', stats.teamName === '酸是盐的妈妈', stats.teamName);
check('自己过题 9', stats.solved === 9, String(stats.solved));
check('自己罚时 978', stats.penalty === 978, String(stats.penalty));
check('提交解析出 9 个题', stats.cellsByAlias.size === 9, String(stats.cellsByAlias.size));
check('C 题有 1 次失败', stats.cellsByAlias.get('C')?.tries === 2, JSON.stringify(stats.cellsByAlias.get('C')));

const summary = summarizeImport(srkRaw, sessionRaw);
check('总队伍数 195', summary.totalTeams === 195, String(summary.totalTeams));
check(
  '自动奖牌线 20 / 59 / 117',
  summary.goldLine === 20 && summary.silverLine === 59 && summary.bronzeLine === 117,
  JSON.stringify([summary.goldLine, summary.silverLine, summary.bronzeLine])
);
check('自己的排名有值', (summary.ownRow?.rank ?? 0) > 0, String(summary.ownRow?.rank));
check('自己的行被标记 own', summary.ownRow?.own === true);
check('榜单总行数 195', summary.rows.length === 195, String(summary.rows.length));
check('前 20 名有金牌', summary.rows.filter((row) => row.medal === 'gold').length === 20);
check(
  '银牌 39 / 铜牌 58',
  summary.rows.filter((row) => row.medal === 'silver').length === 39 &&
    summary.rows.filter((row) => row.medal === 'bronze').length === 58,
  JSON.stringify({
    gold: summary.rows.filter((row) => row.medal === 'gold').length,
    silver: summary.rows.filter((row) => row.medal === 'silver').length,
    bronze: summary.rows.filter((row) => row.medal === 'bronze').length
  })
);
check('自己的行名字正确', summary.ownRow?.name === '酸是盐的妈妈');
check('自己罚时 978', summary.ownRow?.penalty === 978);

const record = { raw_srk: srkRaw, raw_session: sessionRaw, gold_line: 10, silver_line: 50, bronze_line: 100 };
const board = buildScoreboard(record);
check(
  '手动奖牌线生效',
  board.medalLines.gold === 10 && board.medalLines.silver === 50 && board.medalLines.bronze === 100
);
check('手动金牌数量 10', board.rows.filter((row) => row.medal === 'gold').length === 10);
check('自己的行仍在榜中', board.ownRow !== null);

const srkOnly = summarizeImport(srkRaw);
check('仅 srk 时没有自己的行', srkOnly.ownRow === null);
check('仅 srk 时总队伍 194', srkOnly.totalTeams === 194, String(srkOnly.totalTeams));

check(
  '默认奖牌线边界（194 队 → 20/59/117）',
  JSON.stringify(defaultMedalLines(194)) === JSON.stringify({ gold: 20, silver: 59, bronze: 117 })
);
check('奖牌标签', medalLabel('gold') === '金牌');

// srk v0.3.14：队名/组织/成员名可能是本地化对象
const localizedSrk = {
  type: 'general',
  version: '0.3.14',
  contest: {
    title: { 'zh-CN': '第十二届中国大学生程序设计竞赛（乐山）' },
    startAt: '2026-11-22T09:00:00+08:00'
  },
  problems: [{ alias: 'A', title: { 'zh-CN': '环状线', 'en-US': 'Ring' } }],
  rows: [
    {
      user: {
        id: 'K16',
        name: { 'en-US': 'Captain take me not', 'zh-CN': '飞带不长队', fallback: '飞带不长队' },
        organization: { 'zh-CN': '北京大学', 'en-US': 'Peking University' },
        teamMembers: [
          { name: { 'zh-CN': '张三', 'en-US': 'Zhang San' }, role: 'teamMember' },
          { name: '王教练', role: 'coach' }
        ],
        official: true
      },
      score: { value: 1, time: [10, 'min'] },
      statuses: [{ result: 'AC', tries: 1, time: [600, 's'] }]
    },
    {
      user: {
        id: 'A02',
        name: '照夜白',
        organization: '上海交通大学',
        teamMembers: [{ name: '李四' }],
        official: true
      },
      score: { value: 0, time: [0, 'min'] },
      statuses: [{ result: null }]
    }
  ]
};
const localizedBoard = buildScoreboard({
  raw_srk: localizedSrk,
  raw_session: null,
  gold_line: null,
  silver_line: null,
  bronze_line: null
});
check('新版 srk 本地化队名解析', localizedBoard.rows[0].name === '飞带不长队', localizedBoard.rows[0].name);
check('新版 srk 本地化组织解析', localizedBoard.rows[0].organization === '北京大学', localizedBoard.rows[0].organization);
check(
  '新版 srk 成员解析并排除教练',
  localizedBoard.rows[0].members.includes('张三') && !localizedBoard.rows[0].members.includes('王教练'),
  JSON.stringify(localizedBoard.rows[0].members)
);
check('新版 srk 不会出现未命名队伍', localizedBoard.rows.every((row) => row.name !== '未命名队伍'));

// 正式队伍 / 打星队伍：打星不参与奖牌，奖牌按正式排名计算
const starSrk = {
  type: 'general',
  version: '0.3.14',
  contest: { title: { 'zh-CN': '打星测试赛' } },
  problems: [
    { alias: 'A', title: 'A' },
    { alias: 'B', title: 'B' }
  ],
  rows: [
    {
      user: { name: '打星强队', organization: 'X', official: false },
      score: { value: 2, time: [100, 'min'] },
      statuses: [
        { result: 'AC', tries: 1, time: [100, 's'] },
        { result: 'AC', tries: 1, time: [200, 's'] }
      ]
    },
    {
      user: { name: '正式第一', organization: 'Y', official: true },
      score: { value: 2, time: [200, 'min'] },
      statuses: [
        { result: 'AC', tries: 1, time: [300, 's'] },
        { result: 'AC', tries: 1, time: [600, 's'] }
      ]
    },
    {
      user: { name: '打星二队', organization: 'Z', official: false },
      score: { value: 1, time: [20, 'min'] },
      statuses: [
        { result: 'AC', tries: 1, time: [1200, 's'] },
        { result: null }
      ]
    },
    {
      user: { name: '正式第二', organization: 'W', official: true },
      score: { value: 1, time: [50, 'min'] },
      statuses: [
        { result: 'AC', tries: 1, time: [3000, 's'] },
        { result: null }
      ]
    },
    {
      user: { name: '正式第三', organization: 'V', official: true },
      score: { value: 0, time: [0, 'min'] },
      statuses: [{ result: null }, { result: null }]
    }
  ]
};
const starBoard = buildScoreboard({
  raw_srk: starSrk,
  raw_session: null,
  gold_line: 1,
  silver_line: 2,
  bronze_line: 3
});
check('打星队伍不参与奖牌', starBoard.rows.filter((row) => !row.official).every((row) => row.medal === null));
check('正式第一拿金牌', starBoard.rows.find((row) => row.name === '正式第一')?.medal === 'gold');
check('正式第二拿银牌', starBoard.rows.find((row) => row.name === '正式第二')?.medal === 'silver');
check('正式第三拿铜牌', starBoard.rows.find((row) => row.name === '正式第三')?.medal === 'bronze');
check(
  '正式排名在正式队伍内计算',
  starBoard.rows.find((row) => row.name === '正式第一')?.officialRank === 1 &&
    starBoard.rows.find((row) => row.name === '正式第二')?.officialRank === 2,
  JSON.stringify(starBoard.rows.map((row) => ({ name: row.name, rank: row.rank, officialRank: row.officialRank })))
);
check(
  '总队伍 / 正式队伍统计正确',
  starBoard.totalTeams === 5 && starBoard.officialTeams === 3,
  JSON.stringify({ total: starBoard.totalTeams, official: starBoard.officialTeams })
);

console.log(
  `\n新版 srk（本地化队名）示例：${localizedBoard.rows[0].rank} · ${localizedBoard.rows[0].name} · ${localizedBoard.rows[0].organization}`
);

console.log(
  `\n自己的最终排名：第 ${summary.ownRow?.rank} / ${summary.totalTeams}，` +
    `${summary.ownRow?.solved} 题，罚时 ${summary.ownRow?.penalty}，` +
    `${medalLabel(summary.ownRow?.medal ?? null) || '无奖牌'}`
);

// 时间单位：srk score.time 可能是 s / ms / min
const timeSrk = {
  type: 'general',
  contest: { title: '时间单位测试' },
  problems: [{ alias: 'A', title: 'A' }],
  rows: [
    {
      user: { name: '毫秒队', organization: 'X', official: true },
      score: { value: 1, time: [72782000, 'ms'] },
      statuses: [{ result: 'AC', tries: 1, time: [600, 's'] }]
    },
    {
      user: { name: '分钟队', organization: 'Y', official: true },
      score: { value: 1, time: [1260, 'min'] },
      statuses: [{ result: 'AC', tries: 1, time: [600, 's'] }]
    }
  ]
};
const timeBoard = buildScoreboard({
  raw_srk: timeSrk,
  raw_session: null,
  gold_line: null,
  silver_line: null,
  bronze_line: null
});
check(
  'srk score.time 的 ms 单位正确换算',
  timeBoard.rows.find((row) => row.name === '毫秒队')?.penalty === 1213,
  String(timeBoard.rows.find((row) => row.name === '毫秒队')?.penalty)
);
check(
  'srk score.time 的 min 单位正确保留',
  timeBoard.rows.find((row) => row.name === '分钟队')?.penalty === 1260,
  String(timeBoard.rows.find((row) => row.name === '分钟队')?.penalty)
);
check(
  'srk 单题时间仍换算为秒',
  timeBoard.rows.find((row) => row.name === '毫秒队')?.cells[0]?.timeSeconds === 600
);

console.log(`\n===== VP 核心逻辑：${pass} 通过 / ${fail} 失败 =====`);
process.exit(fail ? 1 : 0);

