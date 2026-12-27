import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import {
  billFigures,
  BillRelated,
  BillSheetHead,
  BillTax,
  useBillActions,
} from '../components/BillDetailParts';
import { DocumentTotals } from '../components/DocumentTotals';
import { SettlementStanding } from '../components/Settlement';
import { SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { useRecordVendorDepositTaxInvoice } from '../hooks/useVendorDeposits';
import type { VendorDeposit } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount, isPositive } from '../lib/money';
import { vendorDeposits } from '../lib/sourceDocuments';

const text = messages.vendorDeposits;
const shared = messages.documentForm;
const route = getRouteApi('/shell/purchasing/deposits/$vendorDepositId');

export function VendorDepositPage() {
  const { vendorDepositId } = route.useParams();
  return (
    <SourceDocumentPage
      document={vendorDeposits}
      id={vendorDepositId}
      arrangement={{
        party: {
          label: text.vendorLabel,
          of: (deposit) => shared.refLabel(deposit.vendor.code, deposit.vendor.name),
        },
        date: (deposit) => deposit.posting_date,
        figures: (deposit) => billFigures(deposit, text),
        standing: (deposit) =>
          deposit.settlement !== undefined && (
            <SettlementStanding status={deposit.settlement.status} />
          ),
        sheet: (deposit) => <DepositSheet deposit={deposit} />,
        related: (deposit) => <BillRelated bill={deposit} text={text} />,
        useActions: useDepositActions,
      }}
    />
  );
}

/** A Uang Muka with PPN waits for the Vendor's Faktur Pajak. */
const bearsPpn = (deposit: VendorDeposit) => isPositive(deposit.ppn_amount);

function useDepositActions(deposit: VendorDeposit): DocumentActions {
  const record = useRecordVendorDepositTaxInvoice();
  return useBillActions(deposit, {
    text,
    record,
    bearsPpn: bearsPpn(deposit),
    pay: { vendor_deposit_id: deposit.id },
  });
}

/** The Uang Muka as a document: who it is from, its own dates and number, its value and totals. */
function DepositSheet({ deposit }: { deposit: VendorDeposit }) {
  const minorUnit = deposit.currency.minor_unit;
  return (
    <>
      <BillSheetHead
        bill={deposit}
        text={text}
        label={vendorDeposits.label}
        bearsPpn={bearsPpn(deposit)}
        discounted={false}
      />
      <SheetLines<VendorDeposit>
        rowKey="id"
        anchored={false}
        label={vendorDeposits.label}
        columns={valueColumns(minorUnit)}
        dataSource={[deposit]}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={deposit.notes} />
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            { id: 'vendor-deposit-amount', label: text.amountLabel, amount: deposit.amount },
            { id: 'vendor-deposit-dpp', label: text.totalDppLabel, amount: deposit.dpp_amount },
            { id: 'vendor-deposit-ppn', label: text.totalPpnLabel, amount: deposit.ppn_amount },
            {
              id: 'vendor-deposit-total',
              label: text.totalLabel,
              amount: deposit.total,
              final: true,
            },
            {
              id: 'vendor-deposit-pph23',
              label: text.totalPph23Label,
              amount: deposit.pph23_amount,
            },
            { id: 'vendor-deposit-net', label: text.netPayableLabel, amount: deposit.net_payable },
          ]}
        />
      </SheetFoot>
    </>
  );
}

function valueColumns(minorUnit: number): TableColumnsType<VendorDeposit> {
  return [
    { title: text.descriptionLabel, dataIndex: 'description', key: 'description' },
    {
      title: text.taxCodeLabel,
      key: 'tax-code',
      render: (_, deposit) => <BillTax value={deposit} text={text} minorUnit={minorUnit} />,
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      fixed: 'end',
      render: (_, deposit) => <Amount shown={formatAmount(deposit.amount, minorUnit)} />,
    },
  ];
}
