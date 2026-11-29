// Same-origin API marker — the dependency-free leaf shared by the three
// places that must agree on it:
//   - src/middleware/og-meta.ts injects the tag when THIS process serves
//     the built SPA (the CLI default: one origin for UI + API);
//   - vite.config.ts injects it in DEV, where the Hono app is bridged into
//     the Vite server (apply: 'serve' — a production/Pages build never
//     carries it);
//   - util/apiBase.ts reads it at module load so the frontend talks to its
//     own origin instead of scanning localhost ports for a backend.
//
// Import-free on purpose: vite.config.ts is bundled by esbuild without the
// `@/` alias, so this module must stay a zero-import leaf (same rule as
// middleware/cors-origins.ts).
export const SAME_ORIGIN_API_META_NAME = 'explorer-api';
export const SAME_ORIGIN_API_META_CONTENT = 'same-origin';

// Idempotent by meta name: an html already carrying the tag (e.g. the
// cached index.html served repeatedly) is returned unchanged.
export function injectSameOriginMarker(html: string): string {
  if (new RegExp(`<meta\\b[^>]*name\\s*=\\s*["']${SAME_ORIGIN_API_META_NAME}["']`, 'i').test(html)) {
    return html;
  }
  const tag = `<meta name="${SAME_ORIGIN_API_META_NAME}" content="${SAME_ORIGIN_API_META_CONTENT}" />`;
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, `    ${tag}\n  </head>`);
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, match => `${match}\n    ${tag}`);
  return `${tag}\n${html}`;
}
