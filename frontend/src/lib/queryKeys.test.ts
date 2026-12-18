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
