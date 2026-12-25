import type { SqlMessages } from '../en/sql';

export const sql: { [K in keyof SqlMessages]: string } = {
  'sql.title': 'SQL 控制台',
  'sql.chainInfo':
    '针对本浏览器自身 DuckDB 的只读 SELECT/WITH 查询——所有链的已索引行都在同一个数据库中，并非按链分视图或按链分事件文件。结果上限为 500 行。',

  'sql.gate.title': 'SQL 控制台已锁定——需要管理员令牌。',
  'sql.gate.unconfigured':
    '此后端未配置 ADMIN_TOKEN，因此按设计它拒绝所有 SQL 控制台请求（控制台执行原始 SQL，采用失败即关闭策略）。请在设置令牌后启动服务器——例如：',
  'sql.gate.unauthorized':
    '此后端要求管理员令牌，而本浏览器未存储（或存储了错误的）令牌。请打开设置对话框（右上角 ⚙️ RPC），在“管理员令牌”部分输入服务器的 ADMIN_TOKEN 并保存。',
  'sql.gate.unconfiguredNext':
    '然后通过 ⚙️ RPC → 管理员令牌在本浏览器中存储同一个令牌，重新加载此页面，控制台即可解锁。',
  'sql.gate.unauthorizedNote':
    '该令牌仅存储在本浏览器中，并会作为 x-admin-token 请求头随每个控制台请求发送。',

  'sql.sidebar.aria': '数据库结构',
  'sql.sidebar.tables': '数据表',
  'sql.sidebar.loading': '正在加载结构…',
  'sql.sidebar.unavailable': '结构不可用：{error}',
  'sql.sidebar.unknownError': '未知错误',
  'sql.sidebar.empty': '尚无数据表——索引器会在数据到达时创建它们。',
  'sql.sidebar.fillTitle': '用 "{table}" 的起始查询填充编辑器',

  'sql.editor.aria': 'SQL 查询',
  'sql.editor.running': '运行中…',
  'sql.editor.run': '运行',
  'sql.rateCopy': '控制台每分钟允许 6 次查询。',
  'sql.queryFailed': '查询失败。',
  'sql.history.title': '最近查询',

  'sql.results.aria': '查询结果',
  'sql.results.rowCount.one': '{count} 行',
  'sql.results.rowCount.other': '{count} 行',
  'sql.results.truncatedTitle': '结果集的行数超过了控制台返回的行数',
  'sql.results.truncated':
    '⚠ 仅显示前 500 行——结果已截断；请缩小查询范围（LIMIT / 过滤条件）以查看其余部分',
  'sql.results.empty': '0 行——查询成功执行，但未返回任何行。',
};
