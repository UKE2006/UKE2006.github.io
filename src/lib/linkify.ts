/** 将纯文本中的 http(s) 链接切分成可渲染片段（不生成 HTML，避免 XSS）。 */

export interface LinkedTextSegment {
  type: 'text' | 'link';
  text: string;
  href?: string;
}

const TRAILING_PUNCTUATION = /[.,;:!?，。；：！？）)\]】》]+$/;

export function linkifyText(text: string): LinkedTextSegment[] {
  if (!text) return [];
  const segments: LinkedTextSegment[] = [];
  const pattern = /https?:\/\/[^\s<>"'，。；：！？、（）【】《》]+/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(text)) !== null) {
    const raw = match[0];
    const url = raw.replace(TRAILING_PUNCTUATION, '');
    if (url.length <= 'https://'.length) continue;

    const start = match.index;
    const end = start + url.length;
    if (start > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, start) });
    }
    segments.push({ type: 'link', text: url, href: url });
    lastIndex = end;
    pattern.lastIndex = end;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }
  return segments;
}
