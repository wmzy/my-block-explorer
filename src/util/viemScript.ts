import {
  ARRAY_SUFFIX_PATTERN,
  INT_TYPE_PATTERN,
  parseFormArgsForBuild,
  type ParamComponent,
} from './paramParsing';
import { errorMessage } from './errorHandler';
import { t } from '@/i18n';
import {
  type CastableFunction,
  encodeSelectorCalldata,
  resolveGuessedSelector,
  toAbiFunction,
} from './castCommand';
import { VIEM_CHAIN_EXPORTS } from '@/util/viemChainExports';

export type ViemChainInfo = {
  id: number;
  name: string;
  nativeSymbol: string;
  rpcUrls: readonly string[];
};

type ViemScript =
  | {
    ok: true;
    script: string;
  }
  | {
    ok: false;
    reason: string;
  };

export function buildViemScript({
  func,
  rawArgs,
  contractAddress,
  rpcUrl,
  valueWei,
  overloadInputCounts,
  chain,
  errors,
}: {
  func: CastableFunction;
  rawArgs: readonly (string | null | undefined)[];
  contractAddress: string;
  rpcUrl: string;
  valueWei?: string;
  overloadInputCounts?: readonly number[];
  chain: ViemChainInfo;
  errors?: readonly unknown[];
}): ViemScript {
  const guessed = resolveGuessedSelector(func);
  if (guessed !== undefined && !guessed.ok) return guessed;
  const parsed = parseFormArgsForBuild(func, rawArgs, overloadInputCounts);
  if (!parsed.ok) return { ok: false, reason: parsed.reason };
  const { values, effectiveInputs } = parsed;

  let calldata: `0x${string}` | undefined;
  if (guessed !== undefined) {
    try {
      calldata = encodeSelectorCalldata(guessed.selector, effectiveInputs, values);
    } catch (error) {
      return {
        ok: false,
        reason: t('contractInteract.arg.cannotEncodeCalldata', { message: errorMessage(error) }),
      };
    }
  }

  const isRead = func.stateMutability === 'view' || func.stateMutability === 'pure';
  const exportName = VIEM_CHAIN_EXPORTS.get(chain.id);
  const includeDefineChain = exportName === undefined;

  const lines: string[] = [];

  lines.push(
    isRead
      ? `import { createPublicClient, ${includeDefineChain ? 'defineChain, ' : ''}http } from 'viem';`
      : `import { createWalletClient, ${includeDefineChain ? 'defineChain, ' : ''}http, privateKeyToAccount } from 'viem';`,
  );
  if (exportName !== undefined) {
    lines.push(`import { ${exportName} } from 'viem/chains';`);
  }
  lines.push('');

  let chainExpression: string;
  if (exportName !== undefined) {
    chainExpression = exportName;
  } else {
    lines.push(
      `// ${chain.name} is not exported by viem/chains — defined inline from this explorer's metadata.`,
    );
    lines.push('const chain = defineChain({');
    lines.push(`  id: ${chain.id},`);
    lines.push(`  name: ${tsString(chain.name)},`);
    lines.push(
      `  nativeCurrency: { name: ${tsString(chain.name)}, symbol: ${tsString(chain.nativeSymbol)}, decimals: 18 },`,
    );
    lines.push(
      `  rpcUrls: { default: { http: [${chain.rpcUrls.map(url => tsString(url)).join(', ')}] } },`,
    );
    lines.push('});');
    lines.push('');
    chainExpression = 'chain';
  }

  if (!isRead) {
    lines.push(
      'const account = privateKeyToAccount(\'<ENTER_YOUR_KEY>\'); // Replace with your own private key before running — never commit a real one.',
    );
    lines.push('');
  }

  if (isRead) {
    lines.push('const client = createPublicClient({');
  } else {
    lines.push('const client = createWalletClient({');
    lines.push('  account,');
  }
  lines.push(`  chain: ${chainExpression},`);
  lines.push(`  transport: http(${tsString(rpcUrl)}),`);
  lines.push('});');
  lines.push('');

  if (calldata !== undefined) {
    lines.push('// This ABI entry is guessed from bytecode, so the calldata was built from');
    lines.push('// the real 4-byte selector instead of the (placeholder) function signature.');
    lines.push(isRead ? 'const result = await client.call({' : 'const hash = await client.sendTransaction({');
    lines.push(`  to: ${tsString(contractAddress)},`);
    lines.push(`  data: ${tsString(calldata)},`);
    if (!isRead && func.stateMutability === 'payable' && valueWei !== undefined && valueWei !== '') {
      lines.push(`  value: ${valueWei}n,`);
    }
    lines.push('});');
    lines.push('');
    lines.push(isRead ? 'console.log(result.data);' : 'console.log(hash);');

    return { ok: true, script: lines.join('\n') };
  }

  const functionEntry = formatAbiEntry(toAbiFunction(func, effectiveInputs));
  lines.push('const abi = [');
  if (errors !== undefined && errors.length > 0) {
    lines.push(`${functionEntry},`);
    lines.push(
      '    // Contract error entries (verbatim) so a revert decodes to its name and args.',
    );
    errors.forEach((error, index) => {
      const suffix = index === errors.length - 1 ? '' : ',';
      lines.push(`${formatAbiEntry(error)}${suffix}`);
    });
  } else {
    lines.push(functionEntry);
  }
  lines.push('] as const;');
  lines.push('');

  if (isRead) {
    lines.push('const result = await client.readContract({');
  } else {
    lines.push('const hash = await client.writeContract({');
  }
  lines.push(`  address: ${tsString(contractAddress)},`);
  lines.push('  abi,');
  lines.push(`  functionName: ${tsString(func.name)},`);
  if (values.length > 0) {
    lines.push('  args: [');
    lines.push(
      effectiveInputs
        .map((input, index) => `    ${literalizeArg(input, values[index])}`)
        .join(',\n'),
    );
    lines.push('  ],');
  }
  if (!isRead && func.stateMutability === 'payable' && valueWei !== undefined && valueWei !== '') {
    lines.push(`  value: ${valueWei}n,`);
  }
  lines.push('});');
  lines.push('');

  lines.push(isRead ? 'console.log(result);' : 'console.log(hash);');

  return { ok: true, script: lines.join('\n') };
}

function tsString(value: string): string {
  return `'${value
    .replaceAll('\\', '\\\\')
    .replaceAll('\'', '\\\'')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\t', '\\t')}'`;
}

function formatAbiEntry(entry: unknown): string {
  return JSON.stringify(entry, null, 2)
    .split('\n')
    .map(line => `    ${line}`)
    .join('\n');
}

function literalizeArg(desc: ParamComponent | undefined, value: unknown): string {
  if (desc !== undefined) {
    const arrayMatch = ARRAY_SUFFIX_PATTERN.exec(desc.type);
    if (arrayMatch && Array.isArray(value)) {
      const elementDesc: ParamComponent = {
        name: '',
        type: arrayMatch[1],
        components: desc.components,
      };
      return `[${value.map(element => literalizeArg(elementDesc, element)).join(', ')}]`;
    }
    if (desc.type === 'tuple' && Array.isArray(value)) {
      const components = desc.components ?? [];
      return `[${value.map((element, index) => literalizeArg(components[index], element)).join(', ')}]`;
    }
    if (INT_TYPE_PATTERN.test(desc.type)) {
      if (typeof value === 'bigint') return `${value.toString()}n`;
      try {
        return `${BigInt(String(value)).toString()}n`;
      } catch {
        // Not numeric — fall through to the value-only formatter.
      }
    }
  }
  return literalizeValue(value);
}

function literalizeValue(value: unknown): string {
  if (typeof value === 'bigint') return `${value.toString()}n`;
  if (typeof value === 'string') return tsString(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return `[${value.map(literalizeValue).join(', ')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).map(
      ([key, element]) => `${JSON.stringify(key)}: ${literalizeValue(element)}`,
    );
    return `{ ${entries.join(', ')} }`;
  }
  return String(value);
}
