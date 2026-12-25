import type { SignaturesMessages } from '../en/signatures';

export const signatures: { [K in keyof SignaturesMessages]: string } = {
  'signatures.title': '签名',
  'signatures.pageInfo':
    '通过本浏览器后端的缓存，对照 openchain 签名注册表解析函数选择器与事件 topic0 哈希。不限定于某条链——选择器在任何链上都对同一规范文本取哈希。',
  'signatures.placeholder': '函数选择器（0x + 8 位十六进制）或事件 topic0（0x + 64 位十六进制）',
  'signatures.queryAria': '签名查询输入',
  'signatures.lookUp': '查询',
  'signatures.dataSourceNote':
    '来源于 openchain 签名注册表（公开提交——未命中并不能证明不存在该签名）。查询不会记录在搜索历史中。',
  'signatures.idleHint':
    '输入函数选择器或事件 topic0 即可解析。事件表格中的“查询 topic0”标签会链接到这里并预填内容。',
  'signatures.nameGuidance':
    '名称搜索需要精确签名——请输入 4 字节选择器或 32 字节 topic0。本浏览器后端只解析精确的选择器；无法按名称片段搜索注册表。',

  'signatures.section.functions': '函数',
  'signatures.section.events': '事件',
  'signatures.section.aria': '{title}签名',
  'signatures.inapplicable.topic0':
    '此查询是事件 topic0——函数选择器（0x + 8 位十六进制字符）在此解析。',
  'signatures.inapplicable.selector':
    '此查询是函数选择器——事件 topic0 哈希（0x + 64 位十六进制字符）在此解析。',

  'signatures.error.lookupFailed': '签名查询失败',
  'signatures.unavailable':
    '查询当前不可用——后端无法从 openchain 注册表获得答案。这是临时故障，并非“未匹配”结果。',
  'signatures.retryLookup': '重试查询',
  'signatures.noMatch': 'openchain 注册表中无匹配项。',
  'signatures.noMatchNote':
    '该注册表是公开提交数据库——此处未命中并不能证明不存在该签名。',

  'signatures.invalid.empty':
    '请输入 4 字节函数选择器（0x + 8 个十六进制字符）或 32 字节事件 topic0（0x + 64 个十六进制字符）。',
  'signatures.invalid.notHex': '"{query}" 带有 0x 前缀，但包含非十六进制字符。',
  'signatures.invalid.wrongLength':
    '"{query}" 在 0x 后有 {length} 个十六进制字符——函数选择器恰好为 8 个，事件 topic0 恰好为 64 个。长度是严格的：补零或截断会指向不同的选择器，因此请输入精确宽度的形式。',
  'signatures.invalid.noPrefix':
    '"{query}" 看起来是缺少 0x 前缀的十六进制值——请加上前缀（并注意精确的 8 或 64 长度）后再查询。',
  'signatures.invalid.notSyntax':
    '"{query}" 既不是 0x 前缀的选择器/topic0，也不符合签名语法（字母、数字、_ [ ] , ( )）。',
};
