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
