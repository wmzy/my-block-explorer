import { exec } from 'node:child_process';
import { platform } from 'node:os';
import * as readline from 'node:readline/promises';
import type { UninstallOutcome } from './uninstall';
import { appVersion } from './version';
import { parseCliArgs } from './cliArgs';

const HELP_TEXT = `my-block-explorer - Multi-chain blockchain explorer backend

Usage: my-block-explorer [options] [command]

Commands:
  uninstall            Remove the data this explorer wrote (DuckDB files,
                       solc cache, IDE scratch dir). Shows sizes and asks
                       before deleting; --yes skips the question, --force
                       deletes even if a server is still running. Both are
                       refused for a data directory that does not carry
                       this explorer's database files (--yes and --force
                       answer "are you sure", not "is this ours").

Options:
  -p, --port <number>  Server port (default: 8201, env: PORT)
  --no-open            Do not open browser after start
  -v, --version        Show version
  -h, --help           Show this help

Environment:
  PORT                 Server port (overridden by --port)
  FRONTEND_URL         URL to open in browser (default: this server's UI
                       when the packaged client is present; nothing is
                       opened in API-only mode)
  DATABASE_URL         Main DuckDB file (default: duckdb://data/blockchain.db)
`;

const PACKAGE_REMOVAL_GUIDANCE = `
To remove the package itself:
  - npx / pnpm dlx: nothing is persisted beyond npm's download cache
    (reclaimed automatically by npm)
  - global install: npm rm -g my-block-explorer (or pnpm rm -g)
  - from source: delete the cloned directory

Browser-side settings (theme, IPFS gateway, custom ABIs and search history)
live in your browser's localStorage, not on this machine's disk — export or
inspect them from the app's Settings -> Backup & restore panel, and remove
them with the browser's own site-data controls. The watchlist and address
annotations (label + note) are server data: they live in the DuckDB file
and are removed by the uninstall step above.`;

function openBrowser(url: string): void {
  // Windows: `start` treats a quoted FIRST argument as the new window's
  // TITLE, not the target — `start "https://…" ` opens Explorer on the
  // current directory instead of the browser. The canonical empty-title
  // form `start "" "<url>"` is the only spelling that opens the URL.
  const cmd =
    platform() === 'darwin' ? 'open' : platform() === 'win32' ? `start ""` : 'xdg-open';
  exec(`${cmd} "${url}"`, error => {
    if (error) {
      console.warn(`Could not open browser: ${error.message}`);
      console.log(`Open manually: ${url}`);
    }
  });
}

/**
 * The `uninstall` subcommand. The heavy lifting lives in src/uninstall.ts;
 * this wires the interactive pieces (readline prompt on a TTY, stdout) and
 * maps the outcome onto an exit code.
 */
async function runCliUninstall(flags: { assumeYes: boolean; force: boolean }): Promise<number> {
  // Dynamic import: the server graph constructs the DuckDB adapter, whose
  // constructor mkdirs data/ — importing it here would fabricate the data
  // being measured.
  const { runUninstall } = await import('./uninstall');

  const interactive = process.stdin.isTTY === true;
  const result = await runUninstall({
    cwd: process.cwd(),
    databaseUrl: process.env.DATABASE_URL,
    assumeYes: flags.assumeYes,
    force: flags.force,
    log: line => console.log(line),
    prompt: interactive
      ? async question => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        try {
          const answer = await rl.question(question);
          return /^(y|yes)$/i.test(answer.trim());
        } finally {
          rl.close();
        }
      }
      : undefined,
  });

  console.log(PACKAGE_REMOVAL_GUIDANCE);

  const exitCodeByOutcome: Record<UninstallOutcome, number> = {
    'no-data': 0,
    'kept': 0,
    'cleaned': 0,
    'aborted-server-running': 1,
    'partial-error': 1,
  };
  return exitCodeByOutcome[result.outcome];
}

async function main(): Promise<void> {
  // Parsing lives in src/cliArgs.ts (pure, server-graph-free) so the arg
  // surface is unit-testable; this file keeps only the side effects.
  const result = parseCliArgs(process.argv.slice(2));

  if (result.kind === 'error') {
    console.error(result.message);
    process.exit(result.exitCode);
  }

  if (result.kind === 'help') {
    console.log(HELP_TEXT);
    process.exit(0);
  }

  if (result.kind === 'version') {
    console.log(`my-block-explorer v${appVersion()}`);
    process.exit(0);
  }

  if (result.kind === 'uninstall') {
    const code = await runCliUninstall({
      assumeYes: result.assumeYes,
      force: result.force,
    });
    process.exit(code);
  }

  // Same-origin by default: when the package ships a built client, this
  // process serves it and the browser opens the LOCAL page. That removes
  // the whole hosted-UI → localhost hop, which browsers block (local
  // network policy) or gate behind a permission prompt, and which then
  // also needs a CORS allowlist entry. FRONTEND_URL still wins when set
  // (development pointing at the Vite server, or a deliberate hosted UI).
  // Without a build the CLI stays API-only and opens NOTHING: opening the
  // hosted demo would put the user on the one topology this product does
  // not support (a remote page cannot discover a local backend), so the
  // honest answer is a printed instruction instead of a broken pairing.
  const { resolveBundledClientDir } = await import('./staticAssets');
  const clientDir =
    process.env.SERVE_STATIC_DIR ??
    resolveBundledClientDir(import.meta.url, process.cwd());

  // Dynamic import for the same reason as uninstall: --help/--version/
  // subcommands must not construct the database adapter (it mkdirs data/).
  const { createServer } = await import('./server');
  const { port } = await createServer({ port: result.port, serveStaticDir: clientDir });

  if (result.open) {
    const localUi = clientDir !== null ? `http://localhost:${port}/` : null;
    const url = process.env.FRONTEND_URL ?? localUi;
    if (url !== null) {
      setTimeout(() => openBrowser(url), 1000);
    } else {
      console.log(
        `No packaged frontend found (API-only). API: http://localhost:${port}/api — ` +
        'for the UI run `pnpm dev` (Vite + this server) or `pnpm build:client` and restart.',
      );
    }
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exit(1);
});
