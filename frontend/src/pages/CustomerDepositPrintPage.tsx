import { getRouteApi } from '@tanstack/react-router';
import { Table, type TableColumnsType, theme } from 'antd';

import { PrintedBill } from '../components/PrintedBill';
import { PrintedName } from '../components/PrintedPage';
import { PrintedSourceDocument } from '../components/PrintedSourceDocument';
import type { CustomerDeposit, Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { shownAmount } from '../lib/money';
import { ppnCollectedRows } from '../lib/printedPpnCollected';
import { customerDeposits } from '../lib/sourceDocuments';

const text = messages.customerDepositPrint;
const shared = messages.salesInvoicePrint;
const route = getRouteApi('/print/sales/deposits/$customerDepositId');

export function CustomerDepositPrintPage() {
  const { customerDepositId } = route.useParams();
  return <CustomerDepositPrint id={customerDepositId} />;
}

/** The print of one document, on its own or among several. */
export function CustomerDepositPrint({ id }: { id: string }) {
  return (
    <PrintedSourceDocument document={customerDeposits} id={id} text={text}>
      {(deposit, company) => <PrintedDeposit deposit={deposit} company={company} />}
    </PrintedSourceDocument>
  );
}

function columns(minorUnit: number): TableColumnsType<CustomerDeposit> {
  return [
    {
      title: text.descriptionLabel,
      key: 'description',
      render: (_, { description }) => <PrintedName>{description}</PrintedName>,
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, { amount }) => shownAmount(amount, minorUnit),
    },
  ];
}

/** The Faktur Uang Muka as sent to the Customer: A4 portrait, from the posted deposit. */
function PrintedDeposit({
  deposit,
  company,
}: {
  deposit: CustomerDeposit;
  company: Me['company'];
}) {
  const { token } = theme.useToken();
  const collected = ppnCollectedRows(deposit);
  return (
    <PrintedBill
      bill={deposit}
      company={company}
      title={text.title}
      runningTitle={text.runningTitle}
      voidedLabel={text.voided}
      totalsTitle={text.totalsTitle}
      totals={[
        // Only a posted one is printed, which has all of them.
        { label: text.amountLabel, amount: deposit.amount ?? '0' },
        { label: shared.totalDppLabel, amount: deposit.dpp_amount ?? '0' },
        { label: shared.totalPpnLabel, amount: deposit.ppn_amount ?? '0' },
        { label: shared.totalLabel, amount: deposit.total, due: collected.length === 0 },
        ...(collected.length === 0
          ? []
          : [...collected, { label: shared.netTotalLabel, amount: deposit.net_total, due: true }]),
      ]}
      amountDue={deposit.net_total}
    >
      <Table<CustomerDeposit>
        rowKey="id"
        columns={columns(deposit.currency.minor_unit)}
        dataSource={[deposit]}
        pagination={false}
        style={{ marginTop: token.margin }}
      />
    </PrintedBill>
  );
}
