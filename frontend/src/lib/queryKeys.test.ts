import { QueryClient, type QueryKey } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { type Entity, invalidateEntity, invalidateLedger, queryKeys } from './queryKeys';

async function reaches(
  invalidate: (queryClient: QueryClient) => Promise<void>,
  queryKey: QueryKey,
): Promise<boolean> {
  const queryClient = new QueryClient();
  queryClient.setQueryData(queryKey, {});
  await invalidate(queryClient);
  const invalidated = queryClient.getQueryState(queryKey)?.isInvalidated ?? false;
  queryClient.clear();
  return invalidated;
}

const saved = (entity: Entity) => (queryClient: QueryClient) =>
  invalidateEntity(queryClient, entity);

describe('Rekening Kas/Bank dan Pemetaan Akun saling membatalkan pilihan', () => {
  it('Posting atau Void memuat ulang saldo hari ini di daftar rekening', async () => {
    expect(await reaches(invalidateLedger, queryKeys.cashAccounts.list({ page: 1 }))).toBe(true);
  });

  it('menyimpan rekening memuat ulang kandidat Pemetaan Akun, yang kehilangan Akun rekening itu', async () => {
    expect(await reaches(saved('cashAccounts'), queryKeys.accountMappings.all)).toBe(true);
  });

  it('menyimpan Pemetaan Akun memuat ulang pilihan Akun form rekening', async () => {
    expect(await reaches(saved('accountMappings'), queryKeys.cashAccounts.formOptions)).toBe(true);
  });
});

describe('Penanda Pusat Biaya pada pengguna', () => {
  it('menyimpan Pusat Biaya memuat ulang pengguna, yang membawa penandanya', async () => {
    expect(await reaches(saved('costCenters'), queryKeys.me.all)).toBe(true);
  });
});

describe('Bukti Potong mengikuti Penerimaan Pelanggan dan Pelanggan', () => {
  it('Posting atau Void Penerimaan Pelanggan memuat ulang daftar dan laporan Bukti Potong', async () => {
    const { withholdingCertificates } = queryKeys;
    expect(
      await reaches(invalidateLedger, withholdingCertificates.list({ page: 1, status: 'all' })),
    ).toBe(true);
    expect(
      await reaches(invalidateLedger, withholdingCertificates.unreceivedAsOf('2026-04-15')),
    ).toBe(true);
  });

  it('menyimpan Pelanggan memuat ulang pilihan Pelanggan di filter Bukti Potong', async () => {
    expect(await reaches(saved('customers'), queryKeys.withholdingCertificates.filterOptions)).toBe(
      true,
    );
  });
});

describe('Bukti Potong Vendor mengikuti Tagihan Vendor', () => {
  it('Posting atau Void Tagihan Vendor memuat ulang daftarnya', async () => {
    expect(await reaches(invalidateLedger, queryKeys.vendorWithholdings.list({ page: 1 }))).toBe(
      true,
    );
  });
});

describe('Kredit Pelanggan mengikuti Penerimaan Pelanggan', () => {
  it('Posting atau Void memuat ulang Kredit Pelanggan yang tampil di form dan halaman Pelanggan', async () => {
    expect(
      await reaches(invalidateLedger, queryKeys.customers.creditOf('pelanggan-1', '2026-12-10')),
    ).toBe(true);
  });
});

describe('Sisa dan status pelunasan di daftar', () => {
  it('Posting atau Void memuat ulang daftar Faktur Penjualan, Tagihan Vendor, dan Uang Muka Vendor', async () => {
    for (const list of [queryKeys.salesInvoices, queryKeys.apBills, queryKeys.vendorDeposits]) {
      expect(await reaches(invalidateLedger, list.list({ page: 1 }))).toBe(true);
    }
  });
});
