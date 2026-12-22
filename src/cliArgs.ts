import { parseArgs } from 'node:util';
import { errorMessage } from './util/errorHandler';
import { parseStrictInteger } from './util/strictInteger';

type CliArgsResult =
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'uninstall'; assumeYes: boolean; force: boolean }
  | { kind: 'serve'; port: number | undefined; open: boolean }
  | { kind: 'error'; message: string; exitCode: 1 };

const USAGE_HINT = 'Run \'my-block-explorer --help\' for usage.';

export function parseCliArgs(argv: string[]): CliArgsResult {
  let values: {
    port?: string;
    open?: boolean;
    yes?: boolean;
    force?: boolean;
    help?: boolean;
    version?: boolean;
  };
  let positionals: string[];

  try {
    ({ values, positionals } = parseArgs({
      options: {
        port: { type: 'string', short: 'p' },
        open: { type: 'boolean', default: true },
        yes: { type: 'boolean', short: 'y' },
        force: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
      args: argv,
      allowPositionals: true,
      allowNegative: true,
      strict: true,
    }));
  } catch (error) {
    return {
      kind: 'error',
      message: errorMessage(error),
      exitCode: 1,
    };
  }

  if (values.help) return { kind: 'help' };
  if (values.version) return { kind: 'version' };

  if (positionals.length > 0) {
    const [command, ...rest] = positionals;
    if (command === 'uninstall') {
      if (rest.length > 0) {
        return {
          kind: 'error',
          message: `Unexpected argument${rest.length === 1 ? '' : 's'} after 'uninstall': ${rest.join(' ')}\n${USAGE_HINT}`,
          exitCode: 1,
        };
      }
      return { kind: 'uninstall', assumeYes: values.yes === true, force: values.force === true };
    }
    return {
      kind: 'error',
      message: `Unknown command: ${command}\n${USAGE_HINT}`,
      exitCode: 1,
    };
  }

  const portArg =
    values.port !== undefined ? parseStrictInteger(values.port) : undefined;
  if (portArg !== undefined && (portArg === null || portArg < 1 || portArg > 65535)) {
    return {
      kind: 'error',
      message: `Invalid port: ${values.port}`,
      exitCode: 1,
    };
  }

  return { kind: 'serve', port: portArg, open: values.open !== false };
}
