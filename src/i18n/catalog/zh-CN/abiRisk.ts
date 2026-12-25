import type { AbiRiskMessages } from '../en/abiRisk';

export const abiRisk: { [K in keyof AbiRiskMessages]: string } = {
  'abiRisk.mint.label': '铸造',
  'abiRisk.mint.detail': '存在铸造函数——供应量可被改变',
  'abiRisk.pausable.label': '可暂停',
  'abiRisk.pausable.detail': '可暂停——转账可被中止',
  'abiRisk.blacklist.label': '黑名单',
  'abiRisk.blacklist.detail': '存在黑名单函数——地址可被屏蔽',
  'abiRisk.upgradeable.label': '可升级',
  'abiRisk.upgradeable.detail': '存在升级函数——逻辑可被替换',
  'abiRisk.ownership.label': '所有权控制',
  'abiRisk.ownership.detail': '存在所有权函数——存在特权角色',
  'abiRisk.feeControls.label': '费用控制',
  'abiRisk.feeControls.detail': '存在费用设置函数——费用可被改变',
};
