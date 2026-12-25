import type { PathItemObject } from '../builder';
import { AUTH_OPEN, AUTH_OPT_IN, addressParam, arr, bool, chainIdParam, chainProps, error, fields, int, jsonBody, ok, q, str, tsProp } from '../builder';

// The call routes share one request body; only the from/stateOverride notes differ.
const callBodyFields = (fromDescription: string, stateOverrideDescription: string) =>
  fields({
    functionName: str('Required'),
    args: arr(str(), 'Positional arguments (default [])'),
    value: str('msg.value in wei'),
    from: str(fromDescription),
    stateOverride: fields({}, stateOverrideDescription),
  });

export const contractsPaths: Record<string, PathItemObject> = {
  '/chains/{chainId}/contracts': {
    get: {
      tags: ['Contracts'],
      summary: 'Cached-contract directory (paged)',
      description:
          `Every contract_sources row this explorer has cached for the chain — populated ` +
          `by opening (or force-refreshing) a contract page, never by this endpoint. ` +
          `X-Data-Source: database (local cache, not an on-chain fact). ${AUTH_OPEN}`,
      operationId: 'listCachedContracts',
      parameters: [
        chainIdParam(),
        q('q', 'Optional name/address substring filter'),
        q('limit', 'Page size — default 50, max 100; over-cap or junk → 400', int()),
        q('offset', 'Page offset — default 0, negative clamps to 0, capped at 100,000', int()),
      ],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contracts: arr(
              fields({
                chainId: int(),
                address: str(),
                name: str('null when the cached row carries no name'),
                isVerified: bool(),
                verificationSource: str(),
                updatedAt: str('null when the row has no timestamp'),
              }),
              'Verified first, then most recently updated',
            ),
            total: int('Rows matching the filter, ignoring paging'),
            q: str('The applied filter, null when absent'),
            offset: int(),
            timestamp: tsProp,
          }),
        ),
        400: error('400', 'invalid_limit / invalid_offset.'),
      },
    },
  },
  '/chains/{chainId}/contracts/stats': {
    get: {
      tags: ['Contracts'],
      summary: 'Cached-contract verification counts',
      description:
          `Counts over the chain's cached contract rows (the same local cache the ` +
          `directory endpoint pages). Kept as public API although the bundled frontend ` +
          `no longer calls it. ${AUTH_OPEN}`,
      operationId: 'getContractStats',
      parameters: [chainIdParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            stats: fields({
              total: int(),
              verified: int(),
              unverified: int(),
              partial: int(),
            }),
            timestamp: tsProp,
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/source': {
    get: {
      tags: ['Contracts'],
      summary: 'Verified source and metadata',
      description: `DB cache → Sourcify → Etherscan fallback (immutable once cached). ${AUTH_OPEN}`,
      operationId: 'getContractSource',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            contractSource: fields({
              verificationStatus: str(),
              verificationSource: str(),
              isProxy: bool(),
              abi: arr(fields({}, 'ABI entry')),
              sources: fields({}, 'File name → content'),
              sourceMap: fields(
                {
                  runtime: str('solc s:l:f:j:m source map for deployed bytecode'),
                  creation: str('solc source map for creation bytecode'),
                  sourceIds: fields({}, 'Source filename → compiler source id'),
                },
                'Optional compiler source maps from Sourcify or local/artifact verification',
              ),
            }),
            timestamp: tsProp,
          }),
        ),
        404: error('404', 'not_a_contract (no deployed code at this address).'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/abi': {
    get: {
      tags: ['Contracts'],
      summary: 'ABI plus decoded functions/events/errors',
      description: `Decoded views over the cached ABI; proxy implementations are followed. ${AUTH_OPEN}`,
      operationId: 'getContractAbi',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            abi: arr(fields({}, 'ABI entry')),
            functions: arr(fields({ name: str(), type: str(), inputs: arr(fields({})) })),
            events: arr(fields({ name: str(), type: str() })),
            errors: arr(fields({ name: str(), type: str() })),
            verificationStatus: str(),
            timestamp: tsProp,
          }),
        ),
        404: error('404', 'not_a_contract.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/functions': {
    get: {
      tags: ['Contracts'],
      summary: 'Readable/writable function lists',
      description:
          `Splits the cached ABI (proxy implementations followed) into readFunctions / ` +
          `writeFunctions for the Interact form. Cache-Control: public, max-age=300. ${AUTH_OPEN}`,
      operationId: 'getContractFunctions',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            readFunctions: arr(fields({}, 'Function descriptor')),
            writeFunctions: arr(fields({}, 'Function descriptor')),
            timestamp: tsProp,
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/creation': {
    get: {
      tags: ['Contracts'],
      summary: 'Creation transaction lookup',
      description:
          `Creator, tx hash, block, timestamp and gas of the deployment (X-Data-Source: ` +
          `rpc). An unanswerable chain still answers 200 with found: false — creation ` +
          `is never fabricated. ${AUTH_OPEN}`,
      operationId: 'getContractCreation',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            found: bool(),
            creation: fields(
              {
                txHash: str(),
                blockNumber: int(),
                creator: str(),
                timestamp: str(),
                gasUsed: str('Decimal string'),
                gasPrice: str('Decimal string'),
              },
              'Present only when found',
            ),
            message: str('Why not found, when found is false'),
            timestamp: tsProp,
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/ides': {
    get: {
      tags: ['Contracts'],
      summary: 'Detected local IDE openers',
      description: `Which IDEs the open-in-ide endpoint can spawn on this machine. ${AUTH_OPEN}`,
      operationId: 'listDetectedIdes',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ides: arr(
              fields({
                id: str('vscode | cursor | zed | webstorm | sublime'),
                displayName: str(),
                command: str('Executable the opener spawns'),
              }),
            ),
            timestamp: tsProp,
          }),
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/read': {
    post: {
      tags: ['Contracts'],
      summary: 'Read-only contract call',
      description: `State-changing-free eth_call through the cached ABI (proxy-aware). Rate limit 60/min · burst 20. ${AUTH_OPEN}`,
      operationId: 'readContract',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          functionName: str('Required — ABI function name'),
          args: arr(str(), 'Positional arguments (default [])'),
        }),
      ),
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            functionName: str(),
            args: arr(str()),
            result: fields({}, 'Decoded return values'),
            success: bool(),
            error: str('Revert reason when unsuccessful'),
            timestamp: tsProp,
          }),
        ),
        400: error(
          '400',
          'Missing/invalid functionName/args, ABI unavailable, or the call reverted.',
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/simulate': {
    post: {
      tags: ['Contracts'],
      summary: 'eth_call simulation with optional state override',
      description:
          `Same body as estimate-gas. stateOverride is a foundry-style map applied by ` +
          `the node for this call only (≤10 addresses, ≤32 slots per map; violations → ` +
          `400 invalid_state_override with per-field details). Rate limit 60/min · burst 20. ${
            AUTH_OPEN
          }`,
      operationId: 'simulateContractCall',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(callBodyFields('Simulated sender address', 'Address → { balance?, nonce?, code?, state?, stateDiff? }')),
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            functionName: str(),
            result: fields({}, 'Decoded return values'),
            success: bool(),
            error: str(),
            gasUsed: str('Decimal string when available'),
            timestamp: tsProp,
          }),
        ),
        400: error('400', 'Validation errors or simulation failure (success: false is a 400).'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/estimate-gas': {
    post: {
      tags: ['Contracts'],
      summary: 'Gas estimate (simulate body, incl. stateOverride)',
      description:
          `Same body and override rules as simulate; the override scopes the estimate to ` +
          `this call only. Support depends on the upstream RPC. ${AUTH_OPEN}`,
      operationId: 'estimateContractGas',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(callBodyFields('', 'Same foundry-style map as simulate')),
      responses: {
        200: ok(
          fields({
            ...chainProps,
            contractAddress: str(),
            functionName: str(),
            gasEstimate: str('Decimal string'),
            success: bool(),
            error: str(),
            timestamp: tsProp,
          }),
        ),
        400: error('400', 'Validation errors or estimation failure.'),
      },
    },
  },

  '/chains/{chainId}/contracts/{address}/open-in-ide': {
    post: {
      tags: ['Contracts'],
      summary: 'Write sources to disk and spawn a local IDE',
      description:
          `Writes the (implementation) contract sources under the IDE scratch dir and ` +
          `spawns the chosen editor — a process-spawning write on the backend host, ` +
          `hence the admin gate even in a zero-config session. ${AUTH_OPT_IN}`,
      operationId: 'openContractInIde',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          ide: str('Required — vscode | cursor | zed | webstorm | sublime (see GET .../ides)'),
        }),
      ),
      responses: {
        200: ok(
          fields({
            success: bool(),
            directory: str('Scratch dir the sources were written to'),
            ide: str(),
            timestamp: tsProp,
          }),
        ),
        400: error('400', 'invalid_ide / ide_not_installed / invalid_json.'),
        404: error('404', 'No cached contract source for the address.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/clear-cache': {
    post: {
      tags: ['Contracts'],
      summary: 'Drop the cached contract source',
      description:
          `Non-destructive: the immutable source simply re-fetches from upstream on the ` +
          `next read (this backs the Force Refresh button). ${AUTH_OPT_IN}`,
      operationId: 'clearContractCache',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(fields({ success: bool(), message: str() })),
      },
    },
  },

  '/chains/{chainId}/contracts/{address}/storage-layout': {
    get: {
      tags: ['Storage'],
      summary: 'Verified storage layout',
      description:
          `DB cache → storage-layout-fetcher fallback (immutable once cached); the ` +
          `X-Data-Source header names where the answer came from. 404 means a ` +
          `source answered "no layout"; 503 means no source answered at all. ` +
          `${AUTH_OPEN}`,
      operationId: 'getStorageLayout',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            found: bool(),
            layout: fields({}, 'Storage layout entries (types, slots, offsets)'),
            source: str('Where the layout came from'),
            timestamp: tsProp,
          }),
        ),
        404: error('404', 'No layout — unverified contract or the fetcher cannot cover it.'),
        503: error(
          '503',
          'Lookup failed — every source threw, could not run, or timed out; nothing was learned about the contract and nothing was negative-cached. Retry later.',
        ),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/storage-layout/cache': {
    delete: {
      tags: ['Storage'],
      summary: 'Drop the cached storage layout',
      description:
          `Non-destructive: the layout is immutable upstream and refetches on the next ` +
          `read; a missing entry is a no-op 200. ${AUTH_OPT_IN}`,
      operationId: 'clearStorageLayoutCache',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(fields({ success: bool(), message: str() })),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/storage/{slot}': {
    get: {
      tags: ['Storage'],
      summary: 'Live storage slot read',
      description:
          `eth_getStorageAt at the chain head (X-Data-Source: rpc) — the storage ` +
          `explorer reads slots this way. ${AUTH_OPEN}`,
      operationId: 'getStorageSlot',
      parameters: [
        chainIdParam(),
        addressParam(),
        {
          name: 'slot',
          in: 'path',
          required: true,
          description: 'Storage slot — 0x-hex or a non-negative decimal integer',
          schema: str(),
        },
      ],
      responses: {
        200: ok(
          fields({
            ...chainProps,
            address: str(),
            slot: str('Normalized 0x-hex form'),
            value: str('32-byte 0x-hex word'),
            timestamp: tsProp,
          }),
        ),
        400: error('400', 'invalid_slot (0x-hex or a non-negative decimal integer).'),
      },
    },
  },

  '/chains/{chainId}/contracts/{address}/verify': {
    post: {
      tags: ['Verification'],
      summary: 'Submit a Sourcify verification bundle',
      description:
          `Body { files: { 'metadata.json': string, … } } — submitted through the ` +
          `backend to Sourcify. Success drops the cached unverified source so the next ` +
          `GET re-fetches. Rate limit 3/min · burst 1. ${AUTH_OPT_IN}`,
      operationId: 'submitContractVerification',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          files: fields({}, 'Sourcify bundle: file name → content (metadata.json required)'),
        }),
      ),
      responses: {
        200: ok(
          fields({
            verified: bool(),
            status: str('\'perfect\' | \'partial\' — present when verified'),
            verificationStatus: str('Fresh source status, when the post-verify refresh ran'),
            kind: str('\'unsupported_chain\' | \'rejected\' — present when not verified'),
            message: str('Sourcify\'s own words, when not verified'),
          }),
        ),
        400: error('400', 'invalid_files — structural bundle problems.'),
        502: error('502', 'sourcify_unreachable.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/verify/manual': {
    post: {
      tags: ['Verification'],
      summary: 'Save a local-trust verification mark',
      description:
          `For contracts the remote verifiers cannot cover (anvil/hardhat/private): body ` +
          `{ abi, sourceCode?, name? } — abi must parse to a non-empty array. A sticky ` +
          `local annotation, NOT cryptographic verification; a later Sourcify match ` +
          `supersedes it. Same 3/min · burst 1 bucket as verify. ${AUTH_OPT_IN}`,
      operationId: 'saveManualVerification',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          abi: str('Required — JSON text parsing to a non-empty array'),
          sourceCode: str(),
          name: str(),
        }),
      ),
      responses: {
        200: ok(
          fields({
            verified: bool(),
            verificationSource: str('\'manual\''),
            verificationStatus: str(),
            contractSource: fields({}, 'Freshly re-read source (same shape as GET .../source)'),
          }),
        ),
        400: error('400', 'missing_fields / invalid_abi.'),
      },
    },
    delete: {
      tags: ['Verification'],
      summary: 'Remove the local-trust mark',
      description:
          `Deletes only rows with verificationSource 'manual' — a sourcify/blockscan ` +
          `row answers 404 and stays intact. The next GET re-probes the remote ` +
          `verifiers. ${AUTH_OPT_IN}`,
      operationId: 'deleteManualVerification',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(fields({ success: bool(), message: str() })),
        404: error('404', 'not_found — no manual mark exists for this contract.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/verify/compilers': {
    get: {
      tags: ['Verification'],
      summary: 'solc builds available for compile verification',
      description:
          `The official wasm build list, cached 24h server-side (a degraded answer names ` +
          `why it came from the local cache). ${AUTH_OPEN}`,
      operationId: 'listVerifyCompilers',
      parameters: [chainIdParam(), addressParam()],
      responses: {
        200: ok(
          fields({
            versions: arr(
              fields({ version: str(), longVersion: str(), prerelease: bool() }),
            ),
            degraded: str('Why the list is stale/empty, when it is'),
          }),
        ),
        502: error('502', 'compilers_unavailable.'),
      },
    },
  },
  '/chains/{chainId}/contracts/{address}/verify/compile': {
    post: {
      tags: ['Verification'],
      summary: 'Local compile verification',
      description:
          `Works on chains Sourcify does not cover: the backend downloads the exact ` +
          `solc wasm build (sha256-verified, cached under data/solc-cache), compiles the ` +
          `Standard JSON input (a Hardhat build-info file is accepted verbatim) and ` +
          `matches the runtime bytecode against this chain's RPC. Any match tier ` +
          `persists the source. Same 3/min · burst 1 bucket as verify. ${AUTH_OPT_IN}`,
      operationId: 'verifyByCompilation',
      parameters: [chainIdParam(), addressParam()],
      requestBody: jsonBody(
        fields({
          compilerVersion: str('Required — a version from GET .../verify/compilers'),
          standardJsonInput: fields({}, 'Required — solc Standard JSON input'),
          contractName: str('Required when the input compiles to more than one contract'),
        }),
      ),
      responses: {
        200: ok(
          fields({
            verified: bool(),
            tier: str('\'exact\' | \'matches-metadata-only\' — when verified'),
            contractName: str(),
            compilerVersion: str(),
            comparison: fields({}, 'Bytecode match diff'),
            warnings: arr(str()),
            verificationStatus: str(),
            contractSource: fields({}, 'Freshly re-read source (same shape as GET .../source)'),
            kind: str('\'mismatch\' | \'compile_error\' | \'no_contracts\' | \'no_runtime_bytecode\''),
            message: str(),
            errors: arr(str(), 'Compiler errors, on compile_error'),
          }),
        ),
        400: error(
          '400',
          'invalid_input / contract_name_required / unknown_contract / not_a_contract.',
        ),
        500: error('500', 'compile_failed — the compiler build itself crashed.'),
        502: error(
          '502',
          'compilers_unavailable / compiler_unavailable / rpc_unavailable.',
        ),
      },
    },
  },

  '/chains/{chainId}/etherscan': {
    get: {
      tags: ['Verification'],
      summary: 'Etherscan-compatible contract API (read + status actions)',
      description:
        `One route for tools pointed at this explorer as a Blockscout-style verifier URL ` +
        `(forge --verifier blockscout, hardhat-verify customChains): dispatched on ` +
        `module=contract + action=… with the remaining fields in the query string. Read ` +
        `actions: getsourcecode (address), getabi (address), getcontractcreation ` +
        `(contractaddresses — up to 5, comma-separated) and checkverifystatus (guid). ` +
        `Always HTTP 200 with the Etherscan envelope { status, message, result } — ` +
        `status "1"/message "OK" on success, status "0"/message "NOTOK" with a readable ` +
        `result otherwise (unknown action, unverified contract, unknown guid). Not rate ` +
        `limited; clients poll it. verifysourcecode must be POSTed. ${AUTH_OPEN}`,
      operationId: 'etherscanContractApiRead',
      parameters: [
        chainIdParam(),
        q('module', 'Required — the Etherscan API module; only "contract" is understood'),
        q(
          'action',
          'Required — getsourcecode | getabi | getcontractcreation | checkverifystatus (verifysourcecode only via POST)',
        ),
        q('address', 'Contract address — getsourcecode, getabi'),
        q('guid', 'Verification guid returned by verifysourcecode — checkverifystatus'),
        q(
          'contractaddresses',
          'Comma-separated contract addresses (up to 5) — getcontractcreation',
        ),
      ],
      responses: {
        200: ok(
          fields({
            status: str('\'1\' on success, \'0\' on any verification/validation failure'),
            message: str('\'OK\' when status is \'1\', \'NOTOK\' otherwise'),
            result: fields(
              {},
              'Action-specific: a guid, "Pass - Verified", a one-element source-code record array (SourceCode/ABI/ContractName/…), the ABI JSON string, a creation array, or a readable failure string',
            ),
          }),
        ),
        400: error('400', 'Unsupported chain, or an invalid address parameter.'),
        500: error('500', 'internal_error — an unexpected failure outside the envelope.'),
      },
    },
    post: {
      tags: ['Verification'],
      summary: 'Etherscan-compatible contract verification (verifysourcecode)',
      description:
        `Submits a contract for verification the way forge verify-contract and ` +
        `hardhat-verify do: module=contract&action=verifysourcecode, with contractaddress, ` +
        `sourceCode, compilerversion (a v-prefixed or plain solc version), optional ` +
        `codeformat (solidity-standard-json-input or solidity-single-file), contractname, ` +
        `optimizationUsed, runs and evmversion as urlencoded or multipart form fields ` +
        `(query string wins when both carry a field). Compiles the exact solc build, ` +
        `compares runtime bytecode against this chain's RPC, persists any match tier like ` +
        `POST .../verify/compile and answers with a guid for checkverifystatus. ` +
        `Always HTTP 200 with the Etherscan envelope { status, message, result }: ` +
        `status "1" + guid, or status "0" with a readable result (compile error, bytecode ` +
        `mismatch, unknown compiler version, Vyper unsupported, missing field). Shares the ` +
        `3/min · burst 1 contract-verify bucket. An optional apikey field (or the ` +
        `x-admin-token header) maps to the server's ADMIN_TOKEN: when ADMIN_TOKEN is set a ` +
        `missing or wrong key answers status "0" / result "Invalid API Key". ${AUTH_OPT_IN}`,
      operationId: 'etherscanContractApiWrite',
      parameters: [
        chainIdParam(),
        q('module', 'Required — "contract"'),
        q('action', 'Required — verifysourcecode (checkverifystatus is also accepted verbatim)'),
        q('apikey', 'Mapped to the server\'s ADMIN_TOKEN when configured; query or body'),
        q('guid', 'Verification guid — checkverifystatus'),
      ],
      responses: {
        200: ok(
          fields({
            status: str('\'1\' verified (result is a guid), \'0\' otherwise'),
            message: str('\'OK\' when status is \'1\', \'NOTOK\' otherwise'),
            result: fields(
              {},
              'The guid on success, or a readable failure string (e.g. "Invalid API Key")',
            ),
          }),
        ),
        400: error('400', 'Unsupported chain, or an invalid contract address.'),
        429: error('429', 'rate_limited — the 3/min · burst 1 contract-verify bucket.'),
        500: error('500', 'internal_error — an unexpected failure outside the envelope.'),
      },
    },
  },
};
