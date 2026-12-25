// Charts domain: the chain charts page (blocks/day, block time, gas used, gas fees,
// transactions/day) plus the coverage/sampling labels produced by chartStats.
// English stays byte-identical to the pre-i18n rendering.

export const charts = {
  'charts.title': '{chain} Charts',
  'charts.chainInfo': 'Chain ID: {id}',
  'charts.samplingNote':
    'Derived from block headers, eth_feeHistory windows, and sampled eth_getBlockTransactionCount probes fetched live from this chain’s RPC — sampled estimates, not an indexer’s full-chain aggregation.',

  'charts.card.charts': 'Charts',
  'charts.card.blocksPerDay': 'Blocks per Day',
  'charts.card.blockTime': 'Average Block Time',
  'charts.card.gasUsed': 'Gas Used (sampled)',
  'charts.card.gasPrices': 'Gas Prices (daily avg)',
  'charts.card.txPerDay': 'Transactions per Day (sampled)',

  'charts.unavailable.unsupportedChain': 'Charts unavailable — this chain cannot be reached.',
  'charts.unavailable.rpcError': 'Charts unavailable — the RPC did not answer the block probes.',
  'charts.unavailable.methodNotSupported':
    'Charts unavailable — this RPC does not implement the block methods the series needs.',
  'charts.unavailable.insufficientHistory':
    'Charts unavailable — fewer than one complete day of blocks is resolvable on this chain yet.',

  'charts.gas.unavailable.rpcCap':
    'Fee history unavailable — this RPC refuses fee-history windows even at the minimum size.',
  'charts.gas.unavailable.methodNotSupported':
    'Fee history unavailable — this endpoint does not implement eth_feeHistory.',
  'charts.gas.unavailable.preEip1559':
    'Fee history unavailable — no EIP-1559 base-fee data was returned (pre-EIP-1559 chain).',
  'charts.gas.unavailable.rpcError':
    'Fee history unavailable — the fee-history requests failed.',

  'charts.tx.unavailable.methodNotSupported':
    'Transaction counts unavailable — this endpoint does not implement eth_getBlockTransactionCount.',
  'charts.tx.unavailable.rpcError':
    'Transaction counts unavailable — too few sampled blocks answered to extrapolate any day.',

  'charts.label.blocksPerDay':
    'block numbers at day boundaries — derived from block timestamps',
  'charts.label.blockTime': 'day-boundary block numbers — derived from block timestamps',
  'charts.label.gasUsed': 'sampled: one block per day boundary',

  'charts.gas.source': 'daily averages · {coverage}',
  'charts.gas.chartAria': 'Daily average base fee and priority fee',
  'charts.gas.legendBase': 'Base fee (avg)',
  'charts.gas.legendPriority': 'Priority fee (25th pct reward, avg)',
  'charts.gas.legendPriorityAbsent': 'Priority fee not returned by this RPC',
  'charts.gas.summaryBaseOnly': 'Base fee avg {base}',
  'charts.gas.summaryWithPriority': 'Base fee avg {base} · Priority avg {priority} gwei',
  'charts.gas.partialDays':
    '{partial} of {total} days cover only part of their block span (RPC window limits) — partial days are averaged over the blocks actually returned.',
  'charts.gas.burntFeesNote':
    'Daily burnt-fee totals are not available without full indexing — they need every block’s base fee × gas used, not these samples.',
  'charts.gas.coverageLabel':
    'fee windows cover {covered} of {expected} charted blocks · #{first}–#{last}',
  'charts.gas.coverageLabelPct':
    'fee windows cover {covered} of {expected} charted blocks ({pct}%) · #{first}–#{last}',

  'charts.tx.chartAria': 'Extrapolated transactions per day from sampled blocks',
  'charts.tx.samplingLabel':
    'extrapolated from {samples} sampled blocks per day — counts, not indexer truth',
  'charts.tx.summaryAvg': 'avg {count} tx/day (est.)',
  'charts.tx.thinDays':
    '{thin} of {total} days rest on fewer than {samples} sampled blocks (RPC gaps) — extrapolated from the blocks that answered.',

  'charts.daysNote.one':
    'Showing {count} complete day — this chain has less than the {window}-day window of resolvable history.',
  'charts.daysNote.other':
    'Showing {count} complete days — this chain has less than the {window}-day window of resolvable history.',

  'charts.blocks.chartAria': 'Blocks mined per day',
  'charts.blocks.summaryAvg': 'avg {count} blocks/day',

  'charts.blockTime.chartAria': 'Average block time per day',
  'charts.blockTime.tick': '{value} s',
  'charts.blockTime.summaryAvg': 'avg {value} s/block',

  'charts.gasUsed.chartAria': 'Gas used by the day-boundary block',
  'charts.gasUsed.summaryAvg': 'sampled avg {count} gas/block',
} as const;

export type ChartsMessages = typeof charts;
