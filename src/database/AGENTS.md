# Database Layer

DuckDB with custom PostgreSQL adapter for Drizzle ORM.

## STRUCTURE

```
database/
├── duckdb-postgres-adapter.ts  # PostgreSQL→DuckDB bridge: `createDuckDBAdapter()`, WAL recovery, migration ledger, `migrate()`, `rewriteInsertDefaultTokens`, error classifiers
├── schema.ts                   # Drizzle schema: 21 `duckdbTable` tables + shared column groups (`timestampColumns`, `chainColumns`, `addressColumns`, `chainAddressColumns`)
├── drizzle.ts                  # `db = drizzle(duckdbAdapter, { schema, casing: 'snake_case' })` (adapter cached on `globalThis`, default URL `duckdb://data/blockchain.db`); re-exports the schema
├── db-types.ts                 # Custom column types (bignum/uint256, timestamp, address, hashes, hex, txType, txStatus, datetime) + drizzle-orm/pg-core re-exports
├── dbPath.ts                   # Pure DATABASE_URL → main-db-path parse (`parseMainDbPath`; fallback `data/blockchain.db`)
├── seedBuiltinLabels.ts        # Bundled address-label seeds (`seedBuiltinLabels(db)`) from `config/builtinLabels`
└── init.ts                     # Re-exports `db` + the schema; `sqlCountTotal` helper
```

## WHERE TO LOOK

| Task                      | File                       | Key Export                                                     |
| ------------------------- | -------------------------- | -------------------------------------------------------------- |
| Create DB connection      | duckdb-postgres-adapter.ts | `createDuckDBAdapter()`                                        |
| Add table schema          | schema.ts                  | `duckdbTable()`                                                |
| Run migrations            | duckdb-postgres-adapter.ts | `migrate()` — auto on connect, reads SQL files from `drizzle/` |
| Parse the main DB path    | dbPath.ts                  | `parseMainDbPath()`                                            |
| Seed bundled labels       | seedBuiltinLabels.ts       | `seedBuiltinLabels()`                                          |
| Classify a write failure  | duckdb-postgres-adapter.ts | `isUniqueViolation()` / `isDuplicateClassError()`              |
| Inspect default-token SQL | duckdb-postgres-adapter.ts | `rewriteInsertDefaultTokens()`                                 |

## KEY TYPES

```typescript
// Custom types for DuckDB compatibility
bignum; // BIGNUM (bigint in JS, decimal string on the wire; uint256 is an alias)
timestamp; // TIMESTAMP_S (seconds, no timezone)
address; // char(42) for EVM addresses
txHash; // char(66) for transaction hashes
blockHash; // char(66) for block hashes
hash32; // char(66) for 32-byte roots (stateRoot, transactionsRoot, receiptsRoot)
hexData; // text for dynamic hex payloads
txType; // integer numeric transaction type
txStatus; // integer 0 | 1
datetime; // TIMESTAMP_MS (milliseconds)
```

`db-types.ts` also re-exports `integer`, `varchar`, `text`, `boolean` and
`pgTable as duckdbTable`, `primaryKey`, `unique` from `drizzle-orm/pg-core`.
`schema.ts` builds tables from the shared column groups `timestampColumns`,
`chainColumns`, `addressColumns` and `chainAddressColumns`.

## TABLES

All 21 `duckdbTable` tables with their declared primary keys:

| Table                       | Primary Key                            | Purpose                                                                    |
| --------------------------- | -------------------------------------- | -------------------------------------------------------------------------- |
| `blocks`                    | chainId + number                       | Browse-cache block rows (hash, timestamp, gas, roots…)                     |
| `transactions`              | chainId + hash                         | Browse-cache transaction rows (value, gas, status, input, logsCount)       |
| `contract_events`           | chainId + transactionHash + logIndex   | Indexed decoded events (`decodedArgs`, `data`, `isFinalized`)              |
| `contract_sources`          | chainId + address                      | Verified contract source/ABI + proxy/implementation resolution             |
| `contract_creation_info`    | chainId + address                      | Creation transaction/block lookup rows                                     |
| `indexed_addresses`         | chainId + address                      | Addresses whose history was discovered (`type`, `firstSeen`, `indexedAt`)  |
| `signature_cache`           | kind + selector                        | openchain signature cache (`signature`, `source`, `fetchedAt`)             |
| `address_labels`            | chainId + address                      | Address labels + notes (`source` defaults to `'user'`)                     |
| `watch_subscriptions`       | chainId + address                      | Server-side watch subscriptions + webhook delivery state                   |
| `address_scan_jobs`         | chainId + address                      | Persisted deep-scan job state (`cursorBlock`, status, trace flags, error)  |
| `address_scan_findings`     | chainId + address + txHash             | Deep-scan findings (`blockNumber` etc.)                                    |
| `address_scan_internal_txs` | chainId + address + txHash + tracePath | Deep-scan internal transactions                                            |
| `storage_layouts`           | chainId + address                      | Storage layout cache rows (`layout`, `implementationAddress`)              |
| `indexing_ranges`           | chainId + address + rangeId            | Event-indexing ranges (from/to, direction, cursor, status, progress)       |
| `provider_limits_by_kind`   | chainId + kind                         | Persisted provider span ceilings (`'getLogs'` / `'balanceScan'`)           |
| `user_rpc_configs`          | chainId                                | Custom RPC settings (url, supportsHistory, maxEventRange)                  |
| `address_index_sources`     | chainId                                | Per-chain address-history index source (baseUrl, host)                     |
| `custom_chains`             | chainId                                | User-added chains (name, symbol, rpcUrl, decimals)                         |
| `metadata_packs`            | id                                     | Installed optional metadata packs (itemCount, sourceUrl, license, details) |
| `token_logo_index`          | chainId + address                      | Pack-owned token logo file index (`logoUri`)                               |
| `phishing_addresses`        | address                                | Pack-owned phishing list (chainId, tag, labels, updatedAt)                 |

## NOTES

- No SERIAL/autoincrement type (DuckDB incompatible) — every table declares an
  explicit natural primary key (single `chainId`/`id`/`address`, or a composite
  pair/triple).
- Adapter implements `postgres` package interface for Drizzle compatibility
  (`postgres`-js dialect with `casing: "snake_case"`).
- Schema self-initialization in adapter `ensureTables()`: connect order is
  `recoverWal()` → `createInstance()` → `checkpointWal()` → `ensureTables()`
  (creates the schema + `"drizzle"."__drizzle_migrations"` ledger) → `migrate()`
  (applies `drizzle/*.sql` in filename order and refuses files whose recorded
  hash changed).
- `rewriteInsertDefaultTokens` replaces a bare `default` keyword with `NULL` in
  INSERT SQL (outside quoted literals), so a column defaulted with
  `sql\`now()\``is NULL unless the insert passes`new Date()`explicitly;`ON
  CONFLICT ... set` updates are unaffected.
- One main database (data/blockchain.db, path from dbPath.ts); the former
  per-chain `data/chains/{type}/{name}-{id}.db` subsystem
  (chain-database-manager/chain-schema/chain-drizzle + config/zero-config) was
  dead code — every service writes to the main DB — and was removed in the
  2026-11-09 cleanup wave. `data/chains/` only ever appears at runtime as a
  directory the uninstall/ops surfaces enumerate on disk.
