---
title: 个人主页（本站）
description: 用 Astro 搭建的静态个人主页，作为项目、笔记、工具的统一入口，并预留了接云端后端的空间。
date: 2026-11-27
tags: [Astro, 前端, 建站]
featured: true
status: wip
---

## 目标

把分散在各处的个人内容收拢到一个统一入口：

- 项目展示：做过的东西和复盘；
- 博客/笔记：课程笔记、技术记录；
- 工具：DDL 看板等自己常用的小工具；
- 关于：介绍和联系方式。

## 技术选型

- **Astro 7**：内容驱动的静态站点生成器，输出纯静态 HTML，天然适配 GitHub Pages；
- **Markdown 内容集合**：文章和项目都用 Markdown 管理，新增内容只需要加文件；
- **零成本部署**：GitHub Actions 自动构建并发布到 GitHub Pages。

## 结构

```text
src/
├── components/   # 导航、页脚、卡片等组件
├── content/      # Markdown 内容（blog / projects）
├── layouts/      # 页面骨架
├── pages/        # 路由（文件即路由）
├── styles/       # 全局样式与主题
└── consts.ts     # 站点配置
```

## 下一步

1. 补充真实的个人介绍与项目内容；
2. 加 RSS、站内搜索、标签页；
3. 把 DDL 看板迁移成站内工具。
