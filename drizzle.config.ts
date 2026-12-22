import type { Config } from 'drizzle-kit';

export default {
  schema: './src/database/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  casing: 'snake_case',
  verbose: true,
  strict: true,
} satisfies Config;
