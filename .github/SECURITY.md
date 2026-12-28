# Security policy

## Scope

My Block Explorer is a self-hosted, single-user tool with an intentionally
tokenless local mode
([ADR-0003](../docs/adr/0003-lightweight-local-positioning.md)). **Not a
vulnerability, by design:** with `ADMIN_TOKEN` unset the core-workflow writes
are open to whoever can reach the API; a loopback bind, the host guard
(`ALLOWED_HOSTS`), the CORS allowlist and the cross-site write rejection are
what keep that safe — the whole model is in
[docs/SECURITY.md](../docs/SECURITY.md).

In scope: a way around any of those guards (a cross-site write that lands, a
`Host` the guard should have rejected, an `Origin` that gets allowlisted without
being configured), a route that mutates state without passing its documented
tier, path traversal in the static-asset serving (`src/staticAssets.ts`),
server-side request forgery through user-controlled URLs beyond the documented
ones (watch webhooks deliberately have no SSRF filtering — see
[docs/API.md](../docs/API.md)), and vulnerable dependency versions in the
published package.

## Reporting

Private vulnerability reporting is not enabled on this repository. Until it is,
open a GitHub issue at https://github.com/wmzy/my-block-explorer/issues saying
that you have a potential vulnerability — **without exploit details** — and the
maintainer will move the conversation into a private GitHub Security Advisory
and add you as a collaborator there. Please do not post a working exploit
against a reachable deployment publicly.

## Supported versions

Only the latest release published on npm (`my-block-explorer`,
`my-block-explorer-mcp`) receives fixes; releases are cut automatically from
`main` ([docs/CONTRIBUTING.md](../docs/CONTRIBUTING.md#releases)).
