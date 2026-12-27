import { getRouteApi } from '@tanstack/react-router';

import { billList } from '../components/BillList';
import { DocumentListPage } from '../components/DocumentListPage';
import { fetchAPBills, useAPBillFilterOptions } from '../hooks/useAPBills';
import { messages } from '../lib/messages';
import { apBills } from '../lib/sourceDocuments';

const route = getRouteApi('/shell/purchasing/bills');

const apBillList = billList({
  document: apBills,
  text: messages.apBills,
  idPrefix: 'ap-bill',
  fetchList: fetchAPBills,
  useFilterOptions: useAPBillFilterOptions,
});

export function APBillsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={apBillList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
