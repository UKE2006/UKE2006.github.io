/**
 * Supabase 连接与 RLS 自检脚本
 *
 * 用法：
 *   node tools/check-supabase.mjs
 *
 * 读取：
 *   .env.local        PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_ANON_KEY（必填）
 *   .secrets.local    OWNER_EMAIL / OWNER_PASSWORD（可选，提供后会测试站主写权限）
 *
 * 默认测试（不需要密码）：
 *   - 公开表匿名可读
 *   - 私有表匿名不可读
 *   - 匿名写入被拒
 *
 * 提供站主凭据后额外测试：
 *   - 站主登录
 *   - 站主可建 DDL、写私有路径、读私有路径、改状态、删除
 *   - 匿名仍读不到私有路径
 *
 * 注意：脚本会在 ddl_items 中创建并删除一条测试数据。
 */

import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function loadEnvFile(fileName) {
  const file = path.join(root, fileName);
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, '').trim();
  }
  return env;
}

const env = { ...loadEnvFile('.env.local'), ...loadEnvFile('.secrets.local') };
const BASE_URL = (env.PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const ANON_KEY = env.PUBLIC_SUPABASE_ANON_KEY || '';
const OWNER_EMAIL = env.OWNER_EMAIL || '';
const OWNER_PASSWORD = env.OWNER_PASSWORD || '';

let pass = 0;
let fail = 0;

function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS  ${name}`);
  } else {
    fail += 1;
    console.log(`FAIL  ${name}${detail ? `   ${detail}` : ''}`);
  }
}

async function api(pathname, { method = 'GET', body, token, headers = {} } = {}) {
  const authKey = token || ANON_KEY;
  const response = await fetch(BASE_URL + pathname, {
    method,
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${authKey}`,
      'Content-Type': 'application/json',
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null;
  const text = await response.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data };
}

async function main() {
  if (!BASE_URL || !ANON_KEY) {
    console.error('缺少 PUBLIC_SUPABASE_URL / PUBLIC_SUPABASE_ANON_KEY，请检查 .env.local');
    process.exit(1);
  }
  console.log(`Supabase: ${BASE_URL}`);

  const PUBLIC_TABLES = [
    'ddl_items',
    'goals',
    'goal_milestones',
    'semesters',
    'courses',
    'course_slots',
    'course_adjustments',
    'vp_records',
    'notes',
    'materials',
    'links'
  ];
  for (const table of PUBLIC_TABLES) {
    const result = await api(`/rest/v1/${table}?select=id&limit=1`);
    check(`公开表 ${table} 匿名可读`, result.status === 200, `HTTP ${result.status}`);
  }

  for (const table of ['ddl_private', 'course_private', 'app_owners']) {
    const result = await api(`/rest/v1/${table}?select=*&limit=1`);
    check(`私有表 ${table} 匿名不可读`, result.status === 401 || result.status === 403, `HTTP ${result.status}`);
  }

  const anonWrite = await api('/rest/v1/ddl_items', {
    method: 'POST',
    body: {
      kind: 'event',
      title: 'SHOULD_FAIL_ANON_TEST',
      due_at: new Date().toISOString(),
      status: 'todo'
    }
  });
  check('匿名写入 ddl_items 被拒', anonWrite.status === 401 || anonWrite.status === 403, `HTTP ${anonWrite.status}`);

  if (!OWNER_EMAIL || !OWNER_PASSWORD) {
    console.log('\n未提供站主凭据（.secrets.local），跳过站主写权限测试。');
    console.log(`\n===== 结果：${pass} 通过 / ${fail} 失败 =====`);
    process.exit(fail > 0 ? 1 : 0);
  }

  console.log('\n=== 站主登录与写权限 ===');
  const login = await fetch(`${BASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: OWNER_EMAIL, password: OWNER_PASSWORD })
  });
  const loginData = await login.json();
  const accessToken = loginData.access_token;
  check('站主账号可以登录', Boolean(accessToken), loginData.error_description || loginData.msg || `HTTP ${login.status}`);

  if (!accessToken) {
    console.log(`\n===== 结果：${pass} 通过 / ${fail} 失败 =====`);
    process.exit(1);
  }

  const created = await api('/rest/v1/ddl_items', {
    method: 'POST',
    token: accessToken,
    headers: { Prefer: 'return=representation' },
    body: {
      kind: 'homework',
      title: 'RLS_SELF_TEST_TEMP',
      category: 'test',
      due_at: new Date(Date.now() + 86400000).toISOString(),
      status: 'todo',
      notes: '由 tools/check-supabase.mjs 创建，测试后自动删除'
    }
  });
  check('站主可新建 DDL', created.status === 201, `HTTP ${created.status}`);
  const testId = Array.isArray(created.data) ? created.data[0]?.id : created.data?.id;

  toPrivate: {
    if (!testId) break toPrivate;
    const privateWrite = await api('/rest/v1/ddl_private', {
      method: 'POST',
      token: accessToken,
      headers: { Prefer: 'return=minimal' },
      body: { ddl_id: testId, folder_path: 'D:\\rls-self-test' }
    });
    check('站主可写私有路径', privateWrite.status === 201, `HTTP ${privateWrite.status}`);

    const anonPrivate = await api('/rest/v1/ddl_private?ddl_id=eq.' + testId);
    check('匿名读不到新私有路径', anonPrivate.status === 401 || anonPrivate.status === 403, `HTTP ${anonPrivate.status}`);

    const ownerPrivate = await api('/rest/v1/ddl_private?ddl_id=eq.' + testId, { token: accessToken });
    const hasPath = ownerPrivate.status === 200 && Array.isArray(ownerPrivate.data) && ownerPrivate.data.length === 1;
    check('站主可读私有路径', hasPath, `HTTP ${ownerPrivate.status}`);

    const statusUpdate = await api('/rest/v1/ddl_items?id=eq.' + testId, {
      method: 'PATCH',
      token: accessToken,
      headers: { Prefer: 'return=minimal' },
      body: { status: 'unsubmitted' }
    });
    check('站主可修改状态', statusUpdate.status === 204 || statusUpdate.status === 200, `HTTP ${statusUpdate.status}`);

    const publicRead = await api('/rest/v1/ddl_items?id=eq.' + testId);
    check('公开 DDL 数据匿名可读', publicRead.status === 200 && Array.isArray(publicRead.data) && publicRead.data.length === 1);

    const deleted = await api('/rest/v1/ddl_items?id=eq.' + testId, {
      method: 'DELETE',
      token: accessToken,
      headers: { Prefer: 'return=minimal' }
    });
    check('站主可删除 DDL', deleted.status === 204 || deleted.status === 200, `HTTP ${deleted.status}`);

    const cascade = await api('/rest/v1/ddl_private?ddl_id=eq.' + testId, { token: accessToken });
    check('删除 DDL 后私有路径级联删除', cascade.status === 200 && Array.isArray(cascade.data) && cascade.data.length === 0);
  }

  console.log(`\n===== 结果：${pass} 通过 / ${fail} 失败 =====`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('自检脚本执行失败：', error);
  process.exit(1);
});
