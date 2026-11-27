# 部署与维护指南

这份文档说明如何把本项目部署到 GitHub Pages，以及之后修改网站时要注意什么。

> 当前状态：本地功能与测试已完成，代码已提交到本地 git 仓库；还没有 GitHub remote，也还没有正式部署。

---

## 一、上线前检查

在项目目录执行：

```bash
npm run build
node tools/check-supabase.mjs
node tools/test-timetable.mjs
node tools/test-vp.mjs
```

预期：

- 构建输出 `19 page(s) built`；
- RLS 自检全部通过；
- 课表与 VP 核心逻辑测试全部通过。

另外确认：

- `.env.local` 存在，且包含正确的 `PUBLIC_SUPABASE_URL` / `PUBLIC_SUPABASE_ANON_KEY`；
- `.secrets.local` 不存在（它只用于本地站主自动化测试，不要提交、也不要在部署时使用）；
- `git status` 是干净的。

---

## 二、推荐部署方式：GitHub Pages

项目使用 Astro 静态生成，构建产物在 `dist/`，不需要自己的服务器。

### 1. 创建 GitHub 仓库

推荐仓库名：**`UKE2006.github.io`**

这样站点会部署在根路径：

```text
https://UKE2006.github.io/
```

不需要配置 `BASE_PATH`，最省事。

如果不想用个人主页根仓库，也可以创建普通仓库（例如 `personal-site`），但后面必须额外配置 `BASE_PATH`。

> 仓库可以是 public；本项目所有密钥都在本地 `.env.local` 和 Supabase，不会提交。GitHub Pages 从 private 仓库发布通常需要付费计划，个人主页建议直接 public。

### 2. 关联并推送

```bash
cd D:\project\personal-site
git remote add origin https://github.com/UKE2006/UKE2006.github.io.git
git push -u origin main
```

如果 `origin` 已存在，用 `git remote set-url origin ...` 修改即可。

### 3. 开启 GitHub Pages

1. 仓库 **Settings → Pages**；
2. **Build and deployment → Source** 选择 **GitHub Actions**（不要选 Deploy from a branch）；
3. 回到 **Actions** 页，确认 `Deploy to GitHub Pages` 工作流开始运行。

`.github/workflows/deploy.yml` 已经写好，`main` 分支每次 push 会自动构建并发布。

### 4. 配置 Actions 变量

仓库 **Settings → Secrets and variables → Actions → Variables** 添加：

| 变量名 | 值 |
|---|---|
| `SUPABASE_URL` | `.env.local` 里的 `PUBLIC_SUPABASE_URL` |
| `SUPABASE_ANON_KEY` | `.env.local` 里的 `PUBLIC_SUPABASE_ANON_KEY` |

这两项都是前端公开信息（anon key 本来就会暴露在前端），不属于 secret；真正的权限由 Supabase RLS 控制。

如果部署在普通项目仓库（不是 `<用户名>.github.io`），再添加：

| 变量名 | 值 |
|---|---|
| `BASE_PATH` | `/<仓库名>/`，例如 `/personal-site/` |

### 5. 首次访问与验证

等待 Actions 里的部署任务变绿，打开：

```text
https://UKE2006.github.io/
```

依次检查：

- 首页、目标、课程、课表、VP、笔记、资料、关于都能打开；
- 游客状态下不显示编辑按钮；
- 右上角「站主登录」可以登录；
- 登录后能新建一条测试 DDL，再删除；
- 资料下载、笔记图片、自学 HTML 查看器正常；
- 手机宽度下导航和课表不横向溢出。

---

## 三、如果使用自定义域名

1. 域名服务商添加 DNS：
   - 根域名：A 记录指向 `185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`；
   - 或子域名：CNAME 指向 `UKE2006.github.io`；
2. 仓库 **Settings → Pages → Custom domain** 填域名并保存；
3. DNS 生效后开启 **Enforce HTTPS**；
4. 修改 `.github/workflows/deploy.yml` 里的 `SITE_URL`（或改成从仓库变量读取），并同步修改 `src/consts.ts` 的 `SITE.url`，这样 SEO / 分享链接才正确；
5. 如果以后使用魔法登录 / OAuth，记得在 Supabase **Authentication → URL Configuration** 里把正式域名加入 Site URL / Redirect URLs。当前邮箱密码登录不需要跳转，但改了更好。

---

## 四、以后修改网站的正确流程

### 1. 本地改 → 本地验证 → push

```bash
npm run dev       # 本地开发，默认 4400
npm run build     # 修改后先确认能构建
git add -A
git commit -m "说明这次改了什么"
git push
```

push 后 Actions 会自动重新部署，通常 1–2 分钟。

### 2. 常用命令

```bash
npm run dev       # 开发服务器（有热更新，截图时会有工具栏）
npm run build     # 生产构建
npm run preview   # 预览生产构建，默认 4321；本项目本地常用 4399
node tools/check-supabase.mjs   # RLS / 数据库自检
node tools/test-timetable.mjs   # 课表逻辑测试
node tools/test-vp.mjs          # VP 逻辑测试
```

### 3. 修改 site 级信息

- 名字、邮箱、GitHub、头像：`src/consts.ts` 的 `SITE`
- 导航板块：`src/consts.ts` 的 `NAV`
- 关于页：`src/pages/about.astro`
- 首页：`src/pages/index.astro` + `src/components/home/HomeDashboard.vue`

### 4. 修改数据库结构（重要）

这个项目**没有数据库迁移工具**，所有表结构都在 `supabase/schema.sql`，SQL 需要手动在 Supabase SQL Editor 执行。

新增表 / 字段时：

1. 同时更新 `supabase/schema.sql`；
2. 在 `supabase/migrations/` 下加一个本次变更的 `.sql`（方便以后在已有库上补执行）；
3. 在 Supabase SQL Editor 执行；
4. 检查三件事：
   - `enable row level security`
   - RLS policy（公开读、站主写）
   - **显式 GRANT**（Supabase 不一定会自动给新表授权，之前阶段性目标表就踩过这个坑）
5. 执行 `node tools/check-supabase.mjs` 验证。

不要直接改线上数据库却不更新 SQL 文件，否则以后重装或换项目会丢结构。

### 5. 权限与安全红线

- **绝对不能**把 `service_role` key 写进前端、仓库或任何公开位置；
- `.env.local`、`.secrets.local` 已被 `.gitignore` 忽略，不要手动提交；
- 新表默认应该是「公开只读、站主可写」；
- 私人路径（DDL 文件夹、课程资料路径）必须放在独立私有表，不能放进公开表；
- Storage 新桶要单独写存储 policy；当前 `note-images` / `materials` / `course-html` 是公开读、站主写。

### 6. 修改后回归测试

至少：

- 游客能看到所有公开内容，且看不到编辑按钮、私有路径；
- 站主登录、刷新后仍保持登录、退出正常；
- 增删改一条对应模块的数据；
- `npm run build` 成功；
- 手机宽度下没有横向溢出。

有条件时在 push 前运行 `node tools/check-supabase.mjs`。

### 7. 备份与恢复

- 数据库结构靠 `supabase/schema.sql` + `supabase/migrations/` 恢复；
- 数据定期从 Supabase Dashboard 导出备份（免费 plan 的备份能力有限）；
- Storage 里的文件（笔记图片、资料、自学 HTML）不在数据库备份里，重要文件建议本地也留一份；
- 换电脑时：`git clone` 项目，重新创建 `.env.local` 即可继续开发。

### 8. 常见问题

- **部署后样式/链接 404**：检查是否普通项目仓库但没设置 `BASE_PATH`，以及 Pages Source 是否选了 GitHub Actions。
- **Action 失败**：先在本地跑 `npm run build`；再看 Actions 日志里的变量名是否写错。
- **登录后写数据失败**：确认 Supabase Auth 用户邮箱与 `app_owners` 表一致，并检查新表 GRANT / RLS。
- **改了代码但线上没变**：看 Actions 是否部署成功；浏览器强制刷新；GitHub Pages CDN 可能有短暂缓存。
