---
title: 建站记录：为什么选 Astro + GitHub Pages
description: 记录一下这个个人站的选型思路：静态生成、内容用 Markdown、以后能嵌交互组件、部署零成本。
date: 2026-11-27
tags: [Astro, GitHub Pages, 建站]
---

在动手写这个站点之前，我对比了几种做个人网站的方式，最后选了 **Astro + GitHub Pages**。

## 需求

- 内容会比较多：项目、笔记、文章、工具，以后可能还有更多；
- 大部分页面是静态内容，不需要登录和数据库；
- 偶尔会有交互组件（比如 DDL 看板），以后可能会接云端后端；
- 最好零成本部署、有自己的域名。

## 为什么不直接用纯 HTML

纯 HTML 写几页没问题，但页面一多，导航、页脚、主题这些就要到处复制；文章列表也得手动维护。Astro 的组件和内容集合正好解决这些问题。

## 为什么不是 React / Vue 的 SPA

个人网站以内容为主，SEO 和首屏速度很重要；Astro 默认输出静态 HTML，交互组件才会加载 JS，比较合适。真的需要复杂交互时，也可以通过 islands 用 React/Vue 写局部组件。

## 部署

GitHub Pages 托管静态产物，配合 GitHub Actions 自动构建：

```yaml
on:
  push:
    branches: [main]
```

推送到 `main` 分支之后会自动跑构建并发布，属于"写完 push 就上线"的体验。

后面如果要做 DDL 看板这类需要存数据的工具，再单独接 Supabase 之类的云后端就行了。
