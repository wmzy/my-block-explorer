import { createLogger } from '../../server/logger';
import type { Address } from 'viem';
// Shared AbortController+timer budget wrapper for the plain HTTP fetches.
import { fetchWithTimeout } from '../../util/fetchWithTimeout';
import type { ContractFile, ContractSource } from './types';

const logger = createLogger('contract-source-service');

/**
 * Build the persisted source bundle from an upstream `sources` map, the
 * ONE convention for both Sourcify and Blockscan payloads: a single .sol
 * file serves its content bare (Blockscan previously wrapped even a lone
 * file in a `// File:` header — the same payload shape rendered
 * differently depending on which upstream answered); multiple files join
 * with `// File:` headers; `sourceFiles` is only populated for multi-file
 * payloads.
 */
export function buildSourceBundle(
  sources: Record<string, { content?: string }>,
): { sourceCode: string; sourceFiles?: ContractFile[] } {
  const solFiles = Object.entries(sources).filter(([name]) => name.endsWith('.sol'));
  if (solFiles.length === 0) {
    return { sourceCode: '' };
  }
  if (solFiles.length === 1) {
    return { sourceCode: solFiles[0][1].content ?? '' };
  }
  return {
    sourceCode: solFiles
      .map(([name, src]) => `// File: ${name}\n${src.content ?? ''}`)
      .join('\n\n'),
    sourceFiles: solFiles.map(([name, src]) => ({
      filename: name,
      content: src.content ?? '',
    })),
  };
}

// Fetch contract source from Blockscan
export async function fetchFromBlockscan(
  chainId: number,
  address: Address,
): Promise<ContractSource | null> {
  try {
    const url = `https://vscode.blockscan.com/srcapi/${chainId}/${address}`;
    // Same 8s budget as the sibling explorer-API fetch below: a stalled
    // Blockscan response must not hold the whole source lookup hostage.
    const response = await fetchWithTimeout(url, {}, 8000);

    if (!response.ok) {
      logger.info({ address, chainId, status: response.status }, 'Blockscan API error');
      return null;
    }

    const data = await response.json();

    if (data.status !== '1' || !data.result) {
      return null;
    }

    let sourceData: {
      language?: string;
      sources?: Record<string, { content?: string }>;
      settings?: { optimizer?: { enabled?: boolean; runs?: number }; evmVersion?: string };
      compilerVersion?: string;
    };
    try {
      sourceData = JSON.parse(data.result);
    } catch {
      const ext = data.ext ?? 'sol';
      sourceData = {
        language: 'Solidity',
        sources: { [`contract.${ext}`]: { content: data.result } },
        settings: { optimizer: { enabled: false, runs: 200 } },
      };
    }

    let sourceCode = '';
    let sourceFiles: ContractFile[] | undefined;
    if (sourceData.sources && typeof sourceData.sources === 'object') {
      ({ sourceCode, sourceFiles } = buildSourceBundle(sourceData.sources));
    }

    const name = data.contractName ?? 'Unknown';

    let compilerVersion = sourceData.compilerVersion ?? '';
    if (!compilerVersion) {
      if (sourceData.sources) {
        for (const [, src] of Object.entries(sourceData.sources)) {
          const content = src.content ?? '';
          const pragmaMatch = content.match(/pragma\s+solidity\s+\^?(\d+\.\d+\.\d+)/);
          if (pragmaMatch) {
            compilerVersion = pragmaMatch[1];
            break;
          }
        }
      }
      if (!compilerVersion) {
        const evmVersion = sourceData.settings?.evmVersion;
        if (evmVersion === 'paris' || evmVersion === 'shanghai') {
          compilerVersion = '0.8.20';
        } else {
          compilerVersion = '0.8.0';
        }
      }
    }

    const optimizationEnabled = sourceData.settings?.optimizer?.enabled ?? false;
    const optimizationRuns = sourceData.settings?.optimizer?.runs ?? 200;

    const abi = await fetchAbiFromExplorer(chainId, address);

    return {
      chainId,
      address,
      name,
      compilerVersion,
      optimizationEnabled,
      optimizationRuns,
      sourceCode,
      sourceFiles,
      abi,
      constructorArguments: '',
      verificationStatus: sourceCode ? 'verified' : 'partial',
      verificationSource: 'blockscan',
      verifiedAt: new Date(),
      lastChecked: new Date(),
    };
  } catch (error) {
    logger.error({ err: error }, 'Blockscan fetch error');
    return null;
  }
}

// Fetch the ABI from an Etherscan-compatible explorer API
export async function fetchAbiFromExplorer(chainId: number, address: Address): Promise<string> {
  try {
    const url = `https://api.routescan.io/v2/network/mainnet/evm/${chainId}/etherscan?module=contract&action=getsourcecode&address=${address}`;
    const response = await fetchWithTimeout(url, {}, 8000);
    if (!response.ok) return '[]';

    const data = await response.json();
    if (data.status === '1' && Array.isArray(data.result) && data.result.length > 0) {
      const abi = data.result[0].ABI;
      if (abi && abi !== 'Contract source code not verified') {
        return abi;
      }
    }
  } catch {
    // ignore
  }
  return '[]';
}
