/**
 * 站内链接工具：兼容 GitHub Pages 的 base 路径。
 * 例如部署在 /website/ 下时，withBase('/blog/') 会返回 /website/blog/。
 */

export function withBase(path: string): string {
  if (!path) return '';
  if (
    /^(?:[a-z]+:)?\/\//i.test(path) ||
    path.startsWith('mailto:') ||
    path.startsWith('tel:') ||
    path.startsWith('#')
  ) {
    return path;
  }
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const clean = path.replace(/^\//, '');
  if (!clean) return `${base}/` || '/';
  return `${base}/${clean}`;
}

/** 导航高亮：当前路径是否属于某个导航项 */
export function isActivePath(currentPath: string, href: string): boolean {
  const current = stripBase(currentPath).replace(/\/+$/, '') || '/';
  const target = stripBase(href).replace(/\/+$/, '') || '/';
  if (target === '/') return current === '/';
  return current === target || current.startsWith(`${target}/`);
}

function stripBase(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  let value = path;
  if (base && value.startsWith(`${base}/`)) value = value.slice(base.length);
  return value || '/';
}
