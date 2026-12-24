import type { ErrorsMessages } from '../en/errors';

export const errors: { [K in keyof ErrorsMessages]: string } = {
  'errors.adminTokenRequired':
    '需要管理员令牌——请通过 ⚙️ RPC → Admin token 设置。服务器必须配置 ADMIN_TOKEN。',
};
