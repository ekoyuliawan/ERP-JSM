import type { Me, Permission } from './api/client';

/** Who may read Umur Piutang: the readers of financial reports and of Penerimaan Pelanggan. */
export const receivablesAgingPermissions: readonly Permission[] = [
  'financial_report.read',
  'customer_payment.read',
];

/** Who may read Umur Utang: the readers of financial reports and of Pembayaran Vendor. */
export const payablesAgingPermissions: readonly Permission[] = [
  'financial_report.read',
  'vendor_payment.read',
];

export function can(me: Me, permission: Permission): boolean {
  return me.permissions.includes(permission);
}

/** Whether me holds at least one of permissions, as an endpoint open to several Permissions allows. */
export function canAny(me: Me, permissions: readonly Permission[]): boolean {
  return permissions.some((permission) => can(me, permission));
}
