import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_MCP_API_BASE, createExplorerMcpServer } from './server';
import { ensureBuiltInChainsLoaded } from '../config/chains';

function stderr(line: string): void {
  process.stderr.write(`${line}\n`);
}

async function main(): Promise<void> {
  const apiBase = (process.env.EXPLORER_API_URL ?? DEFAULT_MCP_API_BASE).trim();
  try {
    const parsed = new URL(apiBase);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('not http(s)');
  } catch {
    stderr(`my-block-explorer-mcp: EXPLORER_API_URL must be an http(s) URL, got "${apiBase}"`);
    process.exit(1);
  }

  const server = createExplorerMcpServer({ apiBase });
  await ensureBuiltInChainsLoaded();
  await server.connect(new StdioServerTransport());
  stderr(`my-block-explorer-mcp ready — backend API ${apiBase} (set EXPLORER_API_URL to change)`);

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    stderr(`my-block-explorer-mcp: ${signal}, closing`);
    void server.close().finally(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main().catch(error => {
  stderr(`my-block-explorer-mcp: fatal — ${error instanceof Error ? error.stack : String(error)}`);
  process.exit(1);
});
