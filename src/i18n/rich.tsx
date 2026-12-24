import { Fragment } from 'react';
import type { ReactNode } from 'react';

import type { MessageKey } from './catalog/en';
import { getMessageTemplate } from './locale';

const PLACEHOLDER_RE = /\{(\w+)\}/g;

/**
 * Renders a localized message whose placeholders resolve to React nodes (e.g. <code>),
 * keeping the locale's word order. Unknown placeholders stay verbatim, matching `t()`.
 */
export function richMessage<K extends MessageKey>(
  key: K,
  nodes: Readonly<Record<string, ReactNode>>,
): ReactNode {
  const template = getMessageTemplate(key);
  const parts: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  PLACEHOLDER_RE.lastIndex = 0;
  while ((match = PLACEHOLDER_RE.exec(template)) !== null) {
    if (match.index > last) parts.push(template.slice(last, match.index));
    const name = match[1] ?? '';
    parts.push(
      <Fragment key={parts.length}>
        {Object.prototype.hasOwnProperty.call(nodes, name) ? nodes[name] : match[0]}
      </Fragment>,
    );
    last = match.index + match[0].length;
  }
  if (last < template.length) parts.push(template.slice(last));
  return parts;
}
