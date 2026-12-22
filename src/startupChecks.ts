import { isLoopbackRemoteAddress } from './middleware/cors-origins';

export type StartupSecurityEnv = {
  host?: string | undefined;
  adminToken?: string | undefined;
  enableDebugApi?: string | undefined;
  allowInsecureStart?: string | undefined;
};

type StartupSecurityLevel = 'ok' | 'warn' | 'fatal';

type StartupSecurityPosture = {
  loopback: boolean;
  adminTokenConfigured: boolean;
  debugApiEnabled: boolean;
  level: StartupSecurityLevel;
};

export function isLoopbackHost(host: string | undefined): boolean {
  const value = (host ?? '').trim().toLowerCase();
  if (!value) return true;
  const unbracketed = value.replace(/^\[/, '').replace(/\]$/, '');
  return (
    unbracketed === 'localhost' ||
    unbracketed === '0:0:0:0:0:0:0:1' ||
    isLoopbackRemoteAddress(unbracketed)
  );
}

export function evaluateStartupSecurity(env: StartupSecurityEnv): StartupSecurityPosture {
  const loopback = isLoopbackHost(env.host);
  const adminTokenConfigured = Boolean(env.adminToken);
  const debugApiEnabled = env.enableDebugApi === '1';

  if (!loopback && debugApiEnabled && env.allowInsecureStart !== '1') {
    return { loopback, adminTokenConfigured, debugApiEnabled, level: 'fatal' };
  }
  if (!loopback && (!adminTokenConfigured || debugApiEnabled)) {
    return { loopback, adminTokenConfigured, debugApiEnabled, level: 'warn' };
  }
  return { loopback, adminTokenConfigured, debugApiEnabled, level: 'ok' };
}

function banner(line: string): string {
  const rule = '='.repeat(72);
  return `${rule}\n ${line}\n${rule}`;
}

function insecureWarning(host: string | undefined, posture: StartupSecurityPosture): string {
  const lines = [banner(`SECURITY WARNING: binding to non-loopback host "${host ?? ''}"`)];
  if (!posture.adminTokenConfigured) {
    lines.push(
      ' ADMIN_TOKEN is not configured — every mutating route is UNGATED.',
      ' All writes sit behind the opt-in gate (requireAdminTokenIfConfigured),',
      ' which passes while the token is unset; only the raw-SQL surfaces fail',
      ' closed: the /api/sql console, the /api/debug/db/* routes (when',
      ' ENABLE_DEBUG_API=1) and the /api/ops/uninstall pair.',
      ' Anyone who can reach this host can rewrite RPC config and indexing state.',
      ' Set ADMIN_TOKEN to gate them (requests then need the x-admin-token header).',
    );
  }
  if (posture.debugApiEnabled) {
    lines.push(
      ' ENABLE_DEBUG_API=1 is active: arbitrary SQL execution is exposed at',
      '   POST /debug/db/query — fail-closed on ADMIN_TOKEN (403 without it);',
      '   allowed on this bind only because ALLOW_INSECURE_START=1.',
    );
  }
  lines.push(banner(''));
  return lines.join('\n');
}

function fatalMessage(host: string | undefined): string {
  const rule = '='.repeat(72);
  return [
    rule,
    ` FATAL: refusing to start — ENABLE_DEBUG_API=1 with a non-loopback bind ("${host ?? ''}")`,
    rule,
    ' The debug API exposes arbitrary SQL execution (POST /debug/db/query)',
    ' and must not run on a network-reachable interface. Fix one of:',
    '   - unset ENABLE_DEBUG_API, or',
    '   - set HOST to a loopback address (localhost / 127.0.0.1 / ::1), or',
    '   - explicitly accept the risk with ALLOW_INSECURE_START=1.',
    rule,
  ].join('\n');
}

export function runStartupSecurityChecks(
  env: NodeJS.ProcessEnv = process.env,
): StartupSecurityPosture {
  const posture = evaluateStartupSecurity({
    host: env.HOST,
    adminToken: env.ADMIN_TOKEN,
    enableDebugApi: env.ENABLE_DEBUG_API,
    allowInsecureStart: env.ALLOW_INSECURE_START,
  });

  if (posture.level === 'fatal') {
    console.error(fatalMessage(env.HOST));
    process.exit(1);
  }

  if (posture.level === 'warn') {
    console.warn(insecureWarning(env.HOST, posture));
  }

  return posture;
}
