import { getRouteApi } from '@tanstack/react-router';

import { billList } from '../components/BillList';
import { DocumentListPage } from '../components/DocumentListPage';
import { fetchVendorDeposits, useVendorDepositFilterOptions } from '../hooks/useVendorDeposits';
import { messages } from '../lib/messages';
import { vendorDeposits } from '../lib/sourceDocuments';

const route = getRouteApi('/shell/purchasing/deposits');

const vendorDepositList = billList({
  document: vendorDeposits,
  text: messages.vendorDeposits,
  idPrefix: 'vendor-deposit',
  fetchList: fetchVendorDeposits,
  useFilterOptions: useVendorDepositFilterOptions,
});

export function VendorDepositsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={vendorDepositList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
