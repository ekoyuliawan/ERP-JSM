import { getRouteApi } from '@tanstack/react-router';

import { amountFigure, type KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { closingFacts, SheetHead } from '../components/SheetHead';
import { SheetFoot } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CashTransfer } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { cashTransfers } from '../lib/sourceDocuments';

const text = messages.cashTransfers;
const shared = messages.documentForm;
const route = getRouteApi('/shell/cash-bank/transfers/$cashTransferId');

export function CashTransferPage() {
  const { cashTransferId } = route.useParams();
  return (
    <SourceDocumentPage
      document={cashTransfers}
      id={cashTransferId}
      arrangement={{
        date: (transfer) => transfer.document_date,
        lineChecks: (transfer) => ({
          uncentredFee:
            transfer.fee_account !== undefined && transfer.fee_cost_center === undefined,
        }),
        figures: transferFigures,
        sheet: (transfer) => <TransferSheet transfer={transfer} />,
      }}
    />
  );
}

/** Its Nominal, then what leaves the Rekening asal and what the Rekening tujuan receives. */
function transferFigures(transfer: CashTransfer): KeyFigures {
  return [
    { ...amountFigure(text.amountLabel, transfer.amount, transfer), lead: true },
    amountFigure(text.outflowLabel, transfer.outflow_amount, transfer),
    amountFigure(text.inflowLabel, transfer.inflow_amount, transfer),
  ];
}

/** The Transfer as a document: between which accounts, its fee, and what moves. */
function TransferSheet({ transfer }: { transfer: CashTransfer }) {
  const {
    source_cash_account: source,
    destination_cash_account: destination,
    fee_account: feeAccount,
    fee_cost_center: feeCostCenter,
  } = transfer;
  const facts = [
    { label: text.dateLabel, value: formatDate(transfer.document_date) },
    { label: text.sourceLabel, value: shared.refLabel(source.code, source.name) },
    { label: text.destinationLabel, value: shared.refLabel(destination.code, destination.name) },
    { label: text.referenceLabel, value: transfer.reference },
    {
      label: text.feeAccountLabel,
      value: feeAccount && shared.refLabel(feeAccount.code, feeAccount.name),
    },
    {
      label: text.feeCostCenterLabel,
      value: feeCostCenter && shared.refLabel(feeCostCenter.code, feeCostCenter.name),
    },
    {
      label: text.feeBearerLabel,
      value: transfer.fee_bearer && text.feeBearer[transfer.fee_bearer],
    },
    ...closingFacts(text, cashTransfers.label, transfer),
  ];
  return (
    <>
      <SheetHead facts={facts} />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={transfer.notes} />
        <DocumentTotals
          minorUnit={transfer.currency.minor_unit}
          rows={[
            // What follows from the Nominal is no sum of the rows above it: who bears the fee
            // decides what leaves and what arrives.
            {
              id: 'cash-transfer-amount',
              label: text.amountLabel,
              amount: transfer.amount,
              final: true,
            },
            ...(transfer.fee_amount === undefined
              ? []
              : [
                  {
                    id: 'cash-transfer-fee',
                    label: text.feeAmountLabel,
                    amount: transfer.fee_amount,
                  },
                ]),
            {
              id: 'cash-transfer-outflow',
              label: text.outflowLabel,
              amount: transfer.outflow_amount,
            },
            {
              id: 'cash-transfer-inflow',
              label: text.inflowLabel,
              amount: transfer.inflow_amount,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}
