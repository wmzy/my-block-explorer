import type { BroadcastMessages } from '../en/broadcast';

export const broadcast: { [K in keyof BroadcastMessages]: string } = {
  'broadcast.title': '广播交易',
  'broadcast.decoderFailed': '本地解码器意外失败。',

  'broadcast.disabled.busy': '正在广播…',
  'broadcast.disabled.rechecking': '正在重新检查粘贴的交易…',
  'broadcast.disabled.empty': '请先粘贴已签名的原始交易',
  'broadcast.disabled.invalid': '粘贴的输入无法解码为已签名的交易',
  'broadcast.disabled.mismatch':
    '已禁用：该交易签名用于 {txChain}（链 ID {txChainId}），而非 {chain}（链 ID {chainId}）',

  'broadcast.raw.title': '已签名的原始交易',
  'broadcast.raw.description':
    '广播会把下方字节通过本浏览器为此链（{chain}）使用的 RPC 端点发送——浏览器本身不会存储任何相关记录。解码预览完全在你的浏览器中本地计算，因此 RPC 无法伪造你看到的内容。',
  'broadcast.raw.aria': '原始已签名交易',

  'broadcast.button.broadcast': '广播交易',
  'broadcast.button.broadcasting': '正在广播…',
  'broadcast.button.clearFailure': '清除失败信息',

  'broadcast.decodeError':
    '无法将粘贴的输入解码为已签名的交易——未发送任何内容。{error}',
  'broadcast.failure.lead':
    '该交易未被接受。下方文本是 RPC 端点自己的消息，按原样显示——本浏览器没有添加任何内容。',
  'broadcast.reject.known': '此 RPC 节点已知该交易——它此前可能已被广播过：{message}',
  'broadcast.reject.rejected': '被 RPC 节点拒绝：{message}',

  'broadcast.preview.title': '本地解码——尚未被 RPC 看到',
  'broadcast.preview.description':
    '下方所有内容均在你的浏览器中仅根据粘贴的字节推导得出。在你按下“广播”之前，不会向任何地方发送。',

  'broadcast.warning.wrongNetworkLead': '网络错误。',
  'broadcast.warning.wrongNetwork':
    '{strong} 此交易签名用于 {txChain}（链 ID {txChainId}），但你正在查看 {chain}（链 ID {chainId}）。在此广播无法到达签名链——因此按钮已禁用。',
  'broadcast.warning.legacyLead': '旧版 EIP-155 之前的交易。',
  'broadcast.warning.legacy':
    '{strong} 它不带链 ID，因此原则上可在任何仍接受 EIP-155 之前交易的链上重放。广播保持启用——这由你自行判断，而非浏览器。',
  'broadcast.warning.senderLead': '无法恢复发送方。',
  'broadcast.warning.sender':
    '{strong} 签名未能推导出发送方地址，因此此预览无法将交易归属于任何人——请谨慎对待。',

  'broadcast.field.type': '类型',
  'broadcast.field.chainId': '链 ID',
  'broadcast.field.from': '发送方',
  'broadcast.field.to': '接收方',
  'broadcast.field.value': '价值',
  'broadcast.field.nonce': 'nonce',
  'broadcast.field.gasLimit': 'gas 上限',
  'broadcast.field.gasPrice': 'gas 价格',
  'broadcast.field.maxFeePerGas': '每 gas 最高费用',
  'broadcast.field.maxPriorityFeePerGas': '每 gas 最高优先费用',
  'broadcast.field.maxFeePerBlobGas': '每 blob gas 最高费用',
  'broadcast.field.accessList': '访问列表',
  'broadcast.field.blobVersionedHashes': 'Blob 版本化哈希',
  'broadcast.field.authorizations': '授权列表',
  'broadcast.field.inputData': '输入数据',

  'broadcast.chainId.noneTitle': 'EIP-155 之前的旧版交易不带链 ID',
  'broadcast.chainId.none': '无（EIP-155 之前）',
  'broadcast.from.notRecoverableTitle': '无可恢复的签名——无法确定发送方',
  'broadcast.from.notRecoverable': '无法恢复',
  'broadcast.to.contractCreationTitle': '无接收方——此交易将创建合约',
  'broadcast.to.contractCreation': '合约创建',
  'broadcast.value.pre155Title':
    '以当前查看链的 {symbol} 计价——EIP-155 之前的交易不指定链',
  'broadcast.value.weiTitle': '{wei} wei',

  'broadcast.accessList.count.one': '{num} 条',
  'broadcast.accessList.count.other': '{num} 条',
  'broadcast.blobs.count.one': '{num} 个 blob',
  'broadcast.blobs.count.other': '{num} 个 blob',

  'broadcast.authorizations.title': 'EIP-7702 授权列表条目',
  'broadcast.input.emptyTitle': '此交易不携带输入数据',
  'broadcast.input.empty': '空（0 字节）',
  'broadcast.input.bytesTitle': '{bytes} 字节',
  'broadcast.input.bytes': '{count} 字节 · {preview}',
};
