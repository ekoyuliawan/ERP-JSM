// The reports and the tools of Keuangan.
import type { Row } from './rows.ts';

export const laporan: readonly Row[] = [
  '/finance/general-ledger · label · span.status | span.cut>span',
  '/purchasing/payables-aging · kolom · div.ant-table-content>table: 1–30 hari | 31–60 hari',
  '/purchasing/payables-aging · kolom · div.ant-table-content>table: 31–60 hari | 61–90 hari',
  '/purchasing/payables-aging · kolom · div.ant-table-content>table: 61–90 hari | > 90 hari',
  '/purchasing/payables-aging · kolom · div.ant-table-content>table: > 90 hari | Jumlah',
  '/purchasing/payables-aging · kolom · div.ant-table-content>table: Belum jatuh tempo | 1–30 hari',
  '/sales/receivables-aging · kolom · div.ant-table-content>table: 1–30 hari | 31–60 hari',
  '/sales/receivables-aging · kolom · div.ant-table-content>table: 31–60 hari | 61–90 hari',
  '/sales/receivables-aging · kolom · div.ant-table-content>table: 61–90 hari | > 90 hari',
  '/sales/receivables-aging · kolom · div.ant-table-content>table: Belum jatuh tempo | 1–30 hari',
];
