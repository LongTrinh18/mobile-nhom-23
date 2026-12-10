import type { AdminContext } from '../types/admin';

/** Strict allowlist: never use an arbitrary return URL after staff login. */
export function adminReturnPath(value: unknown): string {
  if (typeof value !== 'string' || value.length > 200 || value.includes('\\') || value.includes('?') || value.includes('#')) return '/admin';
  if (['/admin', '/admin/orders', '/admin/inventory', '/admin/products', '/admin/products/new', '/admin/receipts', '/admin/receipts/new', '/admin/stock-operations', '/admin/stock-operations/new', '/admin/inbox'].includes(value)) return value;
  return /^\/admin\/(orders\/[0-9a-f-]{36}(?:\/print)?|(?:receipts|stock-operations|inbox)\/[0-9a-f-]{36}|products\/[0-9a-f-]{36}\/edit)$/i.test(value) ? value : '/admin';
}

export function validateAdminContext(value: AdminContext | null): AdminContext {
  if (!value || !value.user_id || !['admin', 'manager'].includes(value.role) || !Array.isArray(value.branches)) {
    throw new Error('FORBIDDEN: Tài khoản chưa có quyền quản trị.');
  }
  if (value.role === 'manager' && (!value.branch_id || !value.branches.some(branch => branch.id === value.branch_id && branch.is_active))) {
    throw new Error('FORBIDDEN: Tài khoản chưa được phân công chi nhánh hoạt động.');
  }
  return value;
}

/** UI convenience only. Every backend call independently enforces this same boundary. */
export function resolveAdminBranch(context: AdminContext, requested: string | null): string | null {
  validateAdminContext(context);
  if (context.role === 'manager') {
    if (requested && requested !== context.branch_id) throw new Error('FORBIDDEN: Chi nhánh không được phân công.');
    return context.branch_id;
  }
  if (requested && !context.branches.some(branch => branch.id === requested)) throw new Error('INVALID_BRANCH');
  return requested;
}
