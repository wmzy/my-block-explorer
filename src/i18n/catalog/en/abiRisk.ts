// ABI risk-scan flag copy (W6). Shared by the Contract guessed-ABI banner and the
// Token page risk card; English stays byte-identical to the pre-i18n rendering.

export const abiRisk = {
  'abiRisk.mint.label': 'Mint',
  'abiRisk.mint.detail': 'Mint function present — supply can change',
  'abiRisk.pausable.label': 'Pausable',
  'abiRisk.pausable.detail': 'Pausable — transfers can be halted',
  'abiRisk.blacklist.label': 'Blacklist',
  'abiRisk.blacklist.detail': 'Blacklist function present — addresses can be blocked',
  'abiRisk.upgradeable.label': 'Upgradeable',
  'abiRisk.upgradeable.detail': 'Upgrade function present — logic can be replaced',
  'abiRisk.ownership.label': 'Ownership controls',
  'abiRisk.ownership.detail': 'Ownership functions present — privileged roles exist',
  'abiRisk.feeControls.label': 'Fee controls',
  'abiRisk.feeControls.detail': 'Fee-setting function present — fees can change',
} as const;

export type AbiRiskMessages = typeof abiRisk;
