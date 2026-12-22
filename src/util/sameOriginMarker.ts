const SAME_ORIGIN_API_META_NAME = 'explorer-api';
const SAME_ORIGIN_API_META_CONTENT = 'same-origin';

export function injectSameOriginMarker(html: string): string {
  if (new RegExp(`<meta\\b[^>]*name\\s*=\\s*["']${SAME_ORIGIN_API_META_NAME}["']`, 'i').test(html)) {
    return html;
  }
  const tag = `<meta name="${SAME_ORIGIN_API_META_NAME}" content="${SAME_ORIGIN_API_META_CONTENT}" />`;
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, `    ${tag}\n  </head>`);
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, match => `${match}\n    ${tag}`);
  return `${tag}\n${html}`;
}
