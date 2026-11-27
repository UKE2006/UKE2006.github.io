import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * 内容集合（Content Collections）
 *
 * - 博客：在 src/content/blog/ 下新建 .md 文件
 * - 项目：在 src/content/projects/ 下新建 .md 文件
 * 新增文件后运行 npm run dev / build 即可自动出现在列表里。
 */

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string().default(''),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false)
  })
});

const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    /** 在线演示地址（可选） */
    link: z.string().url().optional(),
    /** 源码仓库地址（可选） */
    repo: z.string().url().optional(),
    /** 是否在首页「精选项目」中展示 */
    featured: z.boolean().default(false),
    status: z.enum(['active', 'wip', 'archived']).default('active')
  })
});

export const collections = { blog, projects };
