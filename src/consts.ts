/**
 * ============================================================
 *  站点全局配置
 *  第一次使用时，把下面这些占位内容改成你自己的就好。
 *  （头像、社交链接、首页「最近在做什么」都在这里）
 * ============================================================
 */

export const SITE = {
  /** 名字：会显示在导航、首页大标题、页脚和文章作者里 */
  author: 'Gyxxxx',
  /** 浏览器标签 / 分享出去时显示的标题 */
  title: 'Gyxxxx的小窝',
  /** 站点简介，会用于首页和 SEO description */
  description: '自然语言处理学习者、算法竞赛选手，以及一些折腾记录。',
  email: '213240187@seu.edu.cn',
  github: 'https://github.com/UKE2006',
  /** GitHub 头像（首页欢迎语右侧） */
  avatar: 'https://avatars.githubusercontent.com/u/263136828?v=4',
  /** 部署后改成你的实际地址；Actions 部署时会用 SITE_URL 覆盖 astro.config 里的 site */
  url: 'https://yourname.github.io'
};

/** 顶部导航：所有板块直接放这里（路径记得带结尾斜杠） */
export const NAV = [
  { href: '/', label: '首页' },
  { href: '/ddl/', label: 'DDL' },
  { href: '/goals/', label: '目标' },
  { href: '/courses/', label: '课程' },
  { href: '/timetable/', label: '课表' },
  { href: '/vp/', label: '比赛' },
  { href: '/notes/', label: '笔记' },
  { href: '/materials/', label: '资料' },
  { href: '/links/', label: '链接' },
  { href: '/about/', label: '关于' }
];

/** 首页右上角的「最近在做什么」（NOW 卡片） */
export const NOW = [
  { label: '在学', text: '自然语言处理 / 图神经网络' },
  { label: '在打', text: '算法竞赛（ICPC / CCPC）' },
  { label: '在做', text: '这个个人网站，以及内网工具 DDL 看板' }
];

/**
 * 工具页数据。
 * 以后工具多了，可以把它抽成 src/content/tools/ 下的 Markdown 内容集合。
 */
export const TOOLS = [
  {
    title: 'DDL 看板',
    description: '作业与事件两类任务：作业三态、事件两态，必填截止时间；作业可保存仅自己可见的文件夹路径。',
    status: '可用',
    href: '/ddl/',
    hrefLabel: '进入 DDL 工作区',
    note: '已迁移到站内工作区：游客可查看，站主登录后可增删改。',
    tags: ['效率', '工作区']
  },
  {
    title: '课程笔记检索',
    description: '把课程笔记、复习资料统一索引起来，支持按课程和关键词搜索。',
    status: '规划中',
    href: '',
    hrefLabel: '',
    note: '占位条目：想加新工具时，在 src/consts.ts 的 TOOLS 里照着加一条即可。',
    tags: ['学习', '检索']
  }
];
