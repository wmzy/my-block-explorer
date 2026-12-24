# ADR-0010: Ship catalog-only metadata and index sources (no bundled data)

- Status: Accepted
- Date: 2026-12-24

## Context

The 2026-12-23 improvement-plan decision record fixed the distribution boundary
for third-party data (decision 5): the package carries directories and
manifests, never the data itself. Two planned items touch it:

- **9.1 address-history index sources** — public keyless sources (Blockscout
  instances, Routescan free tier) are useful suggestions, but their hostnames,
  rate limits and availability change without notice, and the explorer must
  never send an address to a third party before the user opts in.
- **9.5 metadata packs** — token logos, ENS avatars, label sets and phishing
  lists are large, license-dependent datasets that go stale between releases.

A local-first tool shipped as an npm package (`npx my-block-explorer`) cannot
bundle third-party datasets without bloating the tarball, guessing licenses, and
making stale data look authoritative.

## Decision

- **The package ships directories and manifests only.** Today that is
  `src/config/indexSourceCatalog.ts` (chain id, name, base URL, host, notes) and
  `src/config/metadataPackCatalog.ts` (three optional metadata packs: token
  logos from Trust Wallet assets, public labels from `dawsbot/eth-labels`,
  phishing addresses from Forta labelled-datasets — each entry carries source,
  license, notes and the dataset URLs). Future metadata packs ship a manifest
  describing where to fetch a pack, not the pack.
- **No third-party data is bundled**: no token logos, no label dumps, no address
  history, no indexer responses.
- **Use is opt-in and explicit.** A catalog entry is enabled per chain by the
  user after a warning that addresses on that chain will be sent to that host;
  enabling runs a server-side probe and a failing endpoint is not saved.
- **History is never persisted** (plan decision 2): a configured source is
  queried live per address-history read; only the per-chain configuration row
  (`address_index_sources`, migration 0023) is stored.
- **Coverage stays honest**: external indexed history is `partial` data under
  the page's `discovered` level and never counts as `complete` (ADR-0002);
  fallback to the RPC heuristic is labelled with the failed host.

## Consequences

- Catalog entries can go stale — the probe, the fallback path and the visible
  source host are the mitigation; updating the list is an ordinary code change.
- The package stays small and license-clean; metadata pack downloads (9.5) are
  user-triggered from the Ops page, never shipped. Installed pack data lives in
  the local DuckDB (`metadata_packs`, `token_logo_index`, `phishing_addresses`,
  `address_labels` rows with `source = 'pack'`) and the token-logo file cache
  (`<db dir>/metadata/token-logo-cache`); removing a pack deletes its rows and
  cache directory.
- `docs/CONFIG.md` documents both the in-app source configuration and the legacy
  `INDEXER_TX_APIS` env var (still supported as a fallback for chains without a
  stored row).
