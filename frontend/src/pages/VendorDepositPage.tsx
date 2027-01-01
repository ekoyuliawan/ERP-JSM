import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import {
  billFacts,
  BillSettlement,
  BillSheetDetails,
  BillTax,
  BillTaxInvoiceRow,
  billVoidWarning,
  BillWarnings,
  useBillActions,
} from '../components/BillDetailParts';
import { DocumentTotals } from '../components/DocumentTotals';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { SettlementStanding } from '../components/Settlement';
import { LineName, LineNote, LineText, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { useRecordVendorDepositTaxInvoice } from '../hooks/useVendorDeposits';
import type { VendorDeposit } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, shownAmount } from '../lib/money';
import { apBills, vendorDeposits, documentPage } from '../lib/sourceDocuments';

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
        facts: (deposit) =>
          billFacts(deposit, text, remainingFact(deposit), totalsProvisional(deposit)),
        incomplete: (deposit) => deposit.provisional,
        standing: (deposit) =>
          deposit.settlement !== undefined && (
            <SettlementStanding status={deposit.settlement.status} />
          ),
        sheet: (deposit) => <DepositSheet deposit={deposit} />,
        warnings: (deposit) => <BillWarnings bill={deposit} text={text} />,
        settlement: (deposit) => <BillSettlement bill={deposit} text={text} />,
        related: (deposit) => (
          <>
            <BillTaxInvoiceRow bill={deposit} text={text} bearsPpn={bearsPpn(deposit)} />
            <Uses deposit={deposit} />
          </>
        ),
        voidWarning: billVoidWarning,
        useActions: useDepositActions,
      }}
    />
  );
}

/** Whether its totals leave out the value, which a Draf may be saved without. */
function totalsProvisional(deposit: VendorDeposit): boolean {
  return deposit.provisional && (deposit.amount === undefined || deposit.description === '');
}

/** A Uang Muka with PPN waits for the Vendor's Faktur Pajak. */
const bearsPpn = (deposit: VendorDeposit) => isPositive(deposit.ppn_amount ?? '0');

function useDepositActions(deposit: VendorDeposit): DocumentActions {
  const record = useRecordVendorDepositTaxInvoice();
  return useBillActions(deposit, {
    text,
    record,
    bearsPpn: bearsPpn(deposit),
    pay: { vendor_deposit_id: deposit.id },
    blocked: usedVoidBlock(deposit),
  });
}

/** Sisa uang muka, which a Uang Muka has once posted. */
function remainingFact({ balance, currency }: VendorDeposit) {
  return balance === undefined
    ? undefined
    : {
        label: text.depositRemainingLabel,
        money: true,
        value: <Amount shown={formatAmount(balance.remaining, currency.minor_unit)} />,
      };
}

/** A deducted Uang Muka is not voided: the bills that deduct it are voided first. */
function usedVoidBlock(deposit: VendorDeposit) {
  const uses = deposit.balance?.uses ?? [];
  return uses.length === 0
    ? undefined
    : {
        title: text.voidUsedTitle,
        help: [text.voidUsedHelp],
        documents: uses.map((use) => ({
          id: use.ap_bill_id,
          number: use.number,
          page: documentPage(apBills, use.ap_bill_id),
        })),
      };
}

/** The Tagihan Vendor that deducted the Uang Muka, beside its sheet. */
function Uses({ deposit }: { deposit: VendorDeposit }) {
  const { balance, currency } = deposit;
  if (balance === undefined) {
    return null;
  }
  return (
    <RelatedDocuments
      title={text.usesTitle}
      empty={text.noUses}
      entries={balance.uses.map((use) => ({
        id: use.ap_bill_id,
        page: documentPage(apBills, use.ap_bill_id),
        number: use.number,
        detail: formatDate(use.posting_date),
        value: formatAmount(use.amount, currency.minor_unit),
      }))}
    />
  );
}

/** The Uang Muka as a document: who it is from, its own dates and number, its value and totals. */
function DepositSheet({ deposit }: { deposit: VendorDeposit }) {
  const minorUnit = deposit.currency.minor_unit;
  const provisional = totalsProvisional(deposit);
  return (
    <>
      <SheetLines<VendorDeposit>
        rowKey="id"
        anchored={false}
        label={vendorDeposits.label}
        columns={valueColumns(minorUnit)}
        dataSource={[deposit]}
      />
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={deposit.notes} />}
        details={
          <BillSheetDetails
            bill={deposit}
            text={text}
            label={vendorDeposits.label}
            discounted={false}
            numbered={deposit.balance !== undefined}
          />
        }
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            // A provisional one counts nothing yet, and a Nominal of 0 beside the one typed would
            // read as lost.
            ...(provisional
              ? []
              : [
                  {
                    id: 'vendor-deposit-amount',
                    label: text.amountLabel,
                    amount: deposit.amount ?? '0',
                  },
                ]),
            {
              id: 'vendor-deposit-dpp',
              label: text.totalDppLabel,
              amount: deposit.dpp_amount ?? '0',
            },
            {
              id: 'vendor-deposit-ppn',
              label: text.totalPpnLabel,
              amount: deposit.ppn_amount ?? '0',
            },
            {
              id: 'vendor-deposit-total',
              label: provisional ? shared.provisionalTotalLabel : text.totalLabel,
              amount: deposit.total,
              final: true,
            },
            {
              id: 'vendor-deposit-pph23',
              label: text.totalPph23Label,
              amount: deposit.pph23_amount ?? '0',
            },
            {
              id: 'vendor-deposit-net',
              label: provisional ? text.provisionalNetPayableLabel : text.netPayableLabel,
              amount: deposit.net_payable,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

function valueColumns(minorUnit: number): TableColumnsType<VendorDeposit> {
  return [
    {
      title: text.descriptionLabel,
      key: 'description',
      render: (_, deposit) => (
        <>
          <LineName>
            <LineText text={deposit.description === '' ? '–' : deposit.description} />
          </LineName>
          {totalsProvisional(deposit) && <LineNote>{shared.incompleteLabel}</LineNote>}
        </>
      ),
    },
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
      render: (_, deposit) => <Amount shown={shownAmount(deposit.amount, minorUnit)} />,
    },
  ];
}
