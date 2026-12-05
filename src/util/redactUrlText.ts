// Secret-URL scrubber for error text that crosses a trust boundary (API
// error bodies, logs, MCP tool results).
//
// User RPC endpoints routinely embed provider keys in the path or query
// (`https://host/v2/<key>`), and viem bakes the failing URL into
// `BaseError.message` as `URL: <full url>`. Error text therefore must not
// leave the process verbatim. Every http(s) URL in the text is collapsed to
// scheme + host; an unparsable match degrades to `…`. Documentation links
// are collapsed too — deliberately: a scrubber that tries to tell secrets
// from docs links will eventually guess wrong, and losing a docs link is
// cheaper than leaking a key.
const URL_IN_TEXT = /https?:\/\/[^\s<>"'`)\]]+/gi;

export function redactUrlsInText(text: string): string {
  if (!/https?:\/\//i.test(text)) return text;
  return text.replace(URL_IN_TEXT, match => {
    try {
      const { protocol, host } = new URL(match);
      return `${protocol}//${host}/…`;
    } catch {
      return '…';
    }
  });
}
