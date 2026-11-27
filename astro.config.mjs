// @ts-check
import { defineConfig } from 'astro/config';
import vue from '@astrojs/vue';

/**
 * GitHub Pages 部署说明：
 *
 * 1. 推荐把仓库命名为 <你的用户名>.github.io（个人主页根站点）。
 *    Actions 会自动传入 SITE_URL=https://<用户名>.github.io，这里不需要改。
 *
 * 2. 如果放在普通项目仓库里（比如 username/website），
 *    需要在 GitHub 仓库 Settings → Secrets and variables → Actions → Variables
 *    里添加 BASE_PATH=/website/，这样站内链接才会带上前缀。
 *
 * 3. 部署后想要自定义域名：改 SITE_URL 或直接修改下面的默认值即可。
 */
const site = process.env.SITE_URL || 'https://yourname.github.io';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  integrations: [vue()]
});
