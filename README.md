# 个人主页（Astro + GitHub Pages）

一个内容驱动的个人网站骨架：首页、项目、博客、工具、关于；用 Markdown 管理内容，构建成纯静态文件后部署到 GitHub Pages。

## 技术栈

- [Astro 7](https://astro.build) — 静态站点生成器，文件即路由
- **Vue 3 + TypeScript** — 工作区交互模块（Astro islands）
- **Supabase** — Auth（站主登录）、Postgres（RLS 公开读 / 站主写）、Storage（图片、资料、自学 HTML）
- **Markdown + KaTeX** — 笔记正文使用 marked + marked-katex-extension 渲染公式，DOMPurify 清洗 HTML
- 内容集合（Content Collections）+ Markdown — 文章、项目内容
- 原生 CSS — 浅色 / 深色主题、响应式布局，无 UI 框架
- GitHub Actions + GitHub Pages — 零成本自动部署

## 当前进度

- ✅ 基础站点（首页已改为工作区入口；项目 / 博客页面保留待用）
- ✅ 站主登录（游客默认只读；登录状态长期保持，可退出）
- ✅ **DDL 工作区**：作业/事件、三态/两态、截止时间、备注（备注里的 http(s) 链接可直接点击）、仅站主可见的文件夹路径（可复制）
- ✅ **课程**：学期、课程、多时段（星期几/节次/周次/单双周）、教室回退规则、学分/类型/介绍（介绍里的链接可点击）、自学 HTML 上传（站内沙箱查看器渲染）、私有资料路径
- ✅ **课程表**：当前周、周切换、单双周、调课/补课/停课、今天/明天、点击课程跳转课程页
- ✅ **长期目标**：目标列表、可选日期、完成勾选（不放进度条）；每个目标下可以添加多条阶段性目标，并逐条标记完成
- ✅ **资料**：上传/下载小文件、分类与说明、游客可直接下载
- ✅ **VP 记录**：导入 `.srk.json`（可附 `.vp-session.json`）一键生成最终榜单，自动金/银/铜线（前 10% / 30% / 60%）可手动覆盖，高亮自己的队伍，不做回放；文件支持**点击选择或直接拖入**，两个文件顺序无关；兼容 srk v0.3.10 / v0.3.14（新版本地化队名对象）；打星队伍不参与奖牌，奖牌按正式队伍排名计算
- ✅ **笔记**：Markdown 编辑器 + 实时预览 + KaTeX 公式 + 图片上传（支持拖入），草稿 / 公开、搜索、游客阅读
- ✅ **VP 能力图**：可选导入 `.vp-ability.json`（题目 CF 难度 + 13 个能力维度），按自己的 VP 提交累计雷达图与历史趋势；每场根据全部题目的难度/结果计算表现分，总 Rating 独立按表现分更新（省赛/邀请赛/区域赛达到阈值时保护总 Rating）；13 维雷达单独累计；表现分逐题计算并按难度加权：通过题用 20×错次+AC时间 作为单题罚时，与同题正式 AC 队伍平均罚时比较；难题贡献更高，尝试未过和未提交均为 0；无元数据记录不参与
- ✅ **链接**：按分类展示常用网站，站主可增删改和调整顺序，游客直接点击访问
- ✅ **关于页**：自我介绍、在做什么、常用工具、网站说明与联系方式
- ⏳ **部署**：本地功能已全部完成，等待创建 GitHub 仓库并推送（工作流已就绪）

## 界面预览

| 首页 | 移动端 |
|---|---|
| ![首页](screenshots/home.png) | ![移动端](screenshots/mobile-home.png) |

| 深色模式 | 项目详情 |
|---|---|
| ![深色模式](screenshots/dark-home.png) | ![项目详情](screenshots/project-detail.png) |

| DDL 工作区（站主） | DDL 游客视图 |
|---|---|
| ![DDL 工作区](screenshots/ddl-owner.png) | ![DDL 游客视图](screenshots/ddl-guest.png) |

| 课程（站主） | 课程表（站主） |
|---|---|
| ![课程](screenshots/courses-owner.png) | ![课程表](screenshots/timetable-owner.png) |

| 长期目标（站主） | 资料（站主） |
|---|---|
| ![长期目标](screenshots/goals-owner.png) | ![资料](screenshots/materials-owner.png) |

| VP 记录（站主） | VP 最终榜单（站主） |
|---|---|
| ![VP 记录](screenshots/vp-list-owner.png) | ![VP 最终榜单](screenshots/vp-detail-owner.png) |

| VP 导入（站主，支持拖入） | VP 榜单（游客） |
|---|---|
| ![VP 导入](screenshots/vp-import-owner.png) | ![VP 榜单游客](screenshots/vp-detail-guest.png) |

| VP 能力图（模拟能力元数据） |
|---|
| ![VP 能力图](screenshots/vp-ability.png) |

| 笔记列表（站主） | 笔记详情（公式 + 图片） |
|---|---|
| ![笔记列表](screenshots/notes-list.png) | ![笔记详情](screenshots/notes-detail.png) |

| 关于我 |
|---|
| ![关于我](screenshots/about.png) |

> 截图里是占位内容；DDL/课程/目标/资料/VP/笔记截图使用临时示例数据，已清理。VP 榜单使用 `ccpc2025ladies.srk.json` + `vp-session-2026-11-09.json` 示例；能力图截图使用站主实际 VP 数据。长期目标截图中保留了站主实际目标「XCPC金牌计划」作为展示。

## 快速开始（3 步变成你自己的）

1. **改基本信息**：`src/consts.ts` 里的名字、简介、邮箱、GitHub 地址；
2. **写自我介绍**：`src/pages/about.astro`，并删掉/替换 `src/content/blog`、`src/content/projects` 里的示例；
3. **部署上线**：按下面「部署到 GitHub Pages」操作，之后每次 `git push` 自动发布。

## 验证与自检

```bash
# 检查 Supabase 表、匿名 RLS、匿名写入拦截（需要 .env.local）
node tools/check-supabase.mjs

# 课表核心逻辑（周次、单双周、调课/补课/停课、教室回退）纯函数测试
node tools/test-timetable.mjs

# VP 核心逻辑（srk/vp-session 解析、自己的排名、奖牌线）
node tools/test-vp.mjs

# 如果本地有 .secrets.local（OWNER_EMAIL / OWNER_PASSWORD），会额外验证站主登录与写权限
```

`.secrets.local` 只用于本地自动化测试，已被 .gitignore 忽略；测完建议删除。

## 本地运行

要求 Node.js ≥ 22（本机是 v24）。

```bash
npm install        # 第一次运行
npm run dev        # 开发预览：http://localhost:4321
npm run build      # 构建到 dist/
npm run preview    # 本地预览构建结果
```

## 目录结构

```text
personal-site/
├── .github/workflows/deploy.yml   # 推送到 main 自动部署 GitHub Pages
├── public/                        # 静态资源（favicon、robots.txt…）
├── src/
│   ├── components/                # 导航、页脚、项目卡片、文章条目、工具卡片
│   ├── content/
│   │   ├── blog/                  # 博客文章（Markdown，一篇一个文件）
│   │   └── projects/              # 项目介绍（Markdown，一个项目一个文件）
│   ├── layouts/BaseLayout.astro   # 页面骨架：head、主题、导航、页脚
│   ├── pages/                     # 路由
│   │   ├── index.astro            # 首页
│   │   ├── about.astro            # 关于
│   │   ├── blog/                  # 文章列表 + 详情
│   │   ├── projects/              # 项目列表 + 详情
│   │   ├── tools/                 # 工具页
│   │   └── 404.astro
│   ├── styles/global.css          # 全部样式与设计变量
│   ├── consts.ts                  # 站点配置（名字、导航、NOW、工具列表）
│   ├── content.config.ts          # 内容集合的字段校验
│   └── utils/url.ts               # 兼容 GitHub Pages base 路径的链接工具
├── astro.config.mjs
└── tsconfig.json
```

## 怎么改内容

### 1. 改成你自己的信息

编辑 `src/consts.ts`：

```ts
export const SITE = {
  author: '你的名字',
  title: '你的名字 · 个人主页',
  description: '一句话介绍自己',
  email: 'you@example.com',
  github: 'https://github.com/yourname'
};
```

首页大标题、导航、页脚、关于页都会跟着变。导航项 `NAV`、首页「NOW」卡片 `NOW`、工具列表 `TOOLS` 也在同一个文件里。

### 2. 写一篇文章

在 `src/content/blog/` 新建 `my-post.md`：

```md
---
title: 文章标题
description: 一句话摘要
date: 2026-12-01
tags: [标签]
draft: false
---

正文用 Markdown 写即可。
```

### 3. 加一个项目

在 `src/content/projects/` 新建 `my-project.md`：

```md
---
title: 项目名称
description: 一句话介绍
date: 2026-12-01
tags: [标签]
featured: true        # 是否在首页精选展示
status: wip           # active / wip / archived
link: https://example.com   # 可选：在线演示
repo: https://github.com/you/repo   # 可选：源码
---

项目介绍正文。
```

### 4. 加一个页面

在 `src/pages/` 下新建 `xxx.astro`，访问路径就是 `/xxx/`；然后在 `src/consts.ts` 的 `NAV` 里加导航项（记得路径写成 `/xxx/`）。

### 5. 改样式

所有颜色、字体、间距变量都在 `src/styles/global.css` 顶部的 `:root` 和 `html[data-theme="dark"]` 里。

## 部署到 GitHub Pages

> 完整的「首次上线 + 以后修改注意事项」见 [DEPLOY.md](DEPLOY.md)。

### 第 0 步：先准备好 Supabase（工作区后端）

站点的「主页 / 关于 / 项目 / 博客」不需要后端；但 DDL、课程、课表、VP、笔记、资料等工作区模块需要 Supabase。

1. 在 <https://supabase.com> 创建项目（免费 plan，区域建议 Singapore / Tokyo）；
2. 打开 **SQL Editor**，把 [supabase/schema.sql](supabase/schema.sql) 全部粘贴进去，先把文件末尾的 `OWNER_EMAIL_HERE` 改成你的登录邮箱，再 Run；
   - 如果数据库是更早版本、需要单独补“阶段性目标”表，执行 [supabase/migrations/20261128_goal_milestones.sql](supabase/migrations/20261128_goal_milestones.sql)（文件里已包含建表、RLS 策略和 GRANT 授权）；
3. **Authentication → Users** 手动创建你的账号（邮箱 + 密码，勾选 Auto Confirm）；
4. **Authentication → Providers → Email** 关闭 *Allow new users to sign up*（保留 Email provider）；
5. **Project Settings → API** 复制 `Project URL` 和 `anon` / `publishable` key，写入项目根目录的 `.env.local`：

```bash
PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

6. 部署到 GitHub 时，在仓库 **Settings → Secrets and variables → Actions → Variables** 添加：
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`

> 注意：anon key 是公开密钥（前端必然可见），安全性由 RLS 保证；**千万不要把 service_role key 放进前端或仓库**。

### 第 1 步：创建 GitHub 仓库

推荐创建 **`<你的用户名>.github.io`** 的仓库（例如 `zhangsan.github.io`），这样站点会部署在根路径 `https://用户名.github.io/`，最省事。

如果想用普通仓库名（例如 `website`），也可以，但需要额外设置 `BASE_PATH`（见第 4 步）。

### 第 2 步：推送到 GitHub

在本目录执行（把地址换成你自己的仓库）：

```bash
git init -b main
git add .
git commit -m "init: personal site"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

> 第一次 push 需要登录 GitHub（浏览器授权或 Personal Access Token）。

### 第 3 步：开启 GitHub Pages

1. 打开仓库的 **Settings → Pages**；
2. **Build and deployment → Source** 选择 **GitHub Actions**（不要选 Deploy from a branch）；
3. 回到 **Actions** 标签页，等待 `Deploy to GitHub Pages` 工作流跑完；
4. 打开 `https://<你的用户名>.github.io/` 就能看到站点。

之后每次 `git push` 到 `main`，都会自动重新构建发布。

### 第 4 步（可选）：自定义域名

1. 域名服务商处添加 DNS 记录：
   - 根域名：`A` 记录指向 `185.199.108.153`、`185.199.109.153`、`185.199.110.153`、`185.199.111.153`；
   - 或子域名：`CNAME` 记录指向 `<用户名>.github.io`；
2. 仓库 **Settings → Pages → Custom domain** 填入域名并保存；
3. 等 DNS 生效后勾选 **Enforce HTTPS**；
4. 同时把 `astro.config.mjs` 的默认 `site`（或仓库变量）改成你的域名，分享链接和 SEO 会更准确。

### 如果部署在普通项目仓库（/repo 子路径）

在仓库 **Settings → Secrets and variables → Actions → Variables** 新建变量：

- `BASE_PATH` = `/<仓库名>/`（例如 `/website/`）

站点内链接都通过 `src/utils/url.ts` 的 `withBase()` 生成，会自动带上前缀。

## 后续规划

- 部署到 GitHub Pages，并绑定自定义域名（部署步骤见上一节）；
- 笔记增加标签归档、RSS 与站内全文搜索；
- 继续补充真实的个人介绍、项目截图和文章；
- 移动端细节与无障碍体验再打磨。

## 常见问题

**Q：本地 `npm run dev` 正常，GitHub Pages 上样式 / 链接坏了？**
检查是否部署在项目子路径但没设置 `BASE_PATH`；以及是否在仓库 Settings → Pages 里选了 GitHub Actions。

**Q：部署后访问 404 页面不对？**
Astro 会把 `src/pages/404.astro` 构建成 `dist/404.html`，GitHub Pages 会自动使用。

**Q：如何删除示例文章和项目？**
直接删除 `src/content/blog/`、`src/content/projects/` 里对应的 `.md` 文件，并同步修改 `src/consts.ts` 里的工具/介绍占位内容。

**Q：构建失败提示 Node 版本？**
Astro 7 要求 Node ≥ 22。工作流里已固定 `node-version: 24`，本地也建议用 Node 22+。
