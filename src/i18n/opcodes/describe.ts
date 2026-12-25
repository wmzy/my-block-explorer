import { getLocale, translateIn, type Locale } from '../locale';
import { getLoadedOpcodeLookup } from './store';

const EN_UNDEFINED = 'Undefined opcode.';

/**
 * Localized instruction description for the disassembly inspector. English keeps the
 * opcode-table text; zh-CN uses the lazily loaded lookup (and falls back to English
 * only if the chunk has not arrived yet).
 */
export function localizedOpcodeDescription(
  description: string | null,
  op: string,
  locale: Locale = getLocale(),
): string | null {
  if (description === null) return null;
  if (locale !== 'zh-CN') return description;
  if (description === EN_UNDEFINED) {
    return translateIn('zh-CN', 'txCards.opcode.frame.undefinedOpcode');
  }
  const lookup = getLoadedOpcodeLookup();
  return lookup?.(op) ?? description;
}
