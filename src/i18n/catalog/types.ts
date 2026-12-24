// Type helpers that derive message keys and placeholder params from the English
// source catalog (the single source of truth). A placeholder is any `{name}` in
// the message text — see docs/i18n-design-zh.md §4.2.

/** Placeholder parameter names of a message template, e.g. 'Block #{n}' → 'n'. */
export type PlaceholderNames<S extends string> = S extends `${string}{${infer Name}}${infer Rest}`
  ? Name | PlaceholderNames<Rest>
  : never;

/** The params object a message requires; `undefined` when it has no placeholders. */
export type ParamsFor<S extends string> = [PlaceholderNames<S>] extends [never]
  ? undefined
  : { [K in PlaceholderNames<S>]: string | number };
