import { getRouteApi } from '@tanstack/react-router';
import { Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigure, KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { OldInvoiceReceipts, SettlementStanding } from '../components/Settlement';
import { SheetHead } from '../components/SheetHead';
import { LineName, LineNote, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { OpeningReceivable, OpeningReceivableLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { openingReceivables } from '../lib/sourceDocuments';

const text = messages.openingReceivables;
const shared = messages.documentForm;
const settlementText = messages.settlement;
const route = getRouteApi('/shell/sales/opening-receivables/$openingReceivableId');

export function OpeningReceivablePage() {
  const { openingReceivableId } = route.useParams();
  return (
    <SourceDocumentPage
      document={openingReceivables}
      id={openingReceivableId}
      arrangement={{
        figures: openingReceivableFigures,
        sheet: (document) => <OpeningReceivableSheet document={document} />,
        related: (document) =>
          isSettling(document) && (
            <OldInvoiceReceipts lines={document.lines} minorUnit={document.currency.minor_unit} />
          ),
        useActions: useOpeningReceivableActions,
      }}
    />
  );
}

function useOpeningReceivableActions(): DocumentActions {
  return { more: [] };
}

/** Its old invoices have a sisa and receipts of their own once the document is posted. */
function isSettling(document: OpeningReceivable): boolean {
  return document.lines.some((line) => line.settlement !== undefined);
}

/** Its Total and how many invoices it brings in; once posted, what they still owe first. */
function openingReceivableFigures(document: OpeningReceivable): KeyFigures {
  const money = (amount: string) => formatAmount(amount, document.currency.minor_unit);
  const count: KeyFigure = { label: text.lineCountLabel, value: String(document.lines.length) };
  const total = <Amount shown={money(document.total)} struck={document.status === 'VOIDED'} />;
  if (!isSettling(document)) {
    return [{ label: text.totalLabel, lead: true, value: total }, count];
  }
  const outstanding = sumAmounts(
    document.lines.flatMap(({ settlement }) =>
      settlement === undefined ? [] : [settlement.outstanding],
    ),
  );
  return [
    {
      label: settlementText.outstandingLabel,
      lead: true,
      value: <Amount shown={money(outstanding)} />,
    },
    { label: text.totalLabel, value: total },
    count,
  ];
}

/** The Saldo Awal as a document: its date, each old invoice still owed, and their total. */
function OpeningReceivableSheet({ document }: { document: OpeningReceivable }) {
  const minorUnit = document.currency.minor_unit;
  const facts = [
    { label: text.dateLabel, value: formatDate(document.document_date) },
    {
      label: text.currencyLabel,
      value: text.currencyValue(document.currency.code, document.exchange_rate),
    },
    // Before Posting the title carries the Kode itself.
    {
      label: messages.sourceDocument(openingReceivables.label).codeLabel,
      value: document.number === undefined ? undefined : document.draft_code,
    },
  ];
  return (
    <>
      <SheetHead facts={facts} />
      <SheetLines<OpeningReceivableLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit, isSettling(document))}
        dataSource={document.lines}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={document.notes} />
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'opening-receivable-total',
              label: text.totalLabel,
              amount: document.total,
              final: true,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

/** `settling` adds what each old invoice still owes, with where it stands under it. */
function lineColumns(
  minorUnit: number,
  settling: boolean,
): TableColumnsType<OpeningReceivableLine> {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  // One column for both: a column each would push the status out of sight at 1200px.
  const settlementColumns: TableColumnsType<OpeningReceivableLine> = settling
    ? [
        {
          title: settlementText.outstandingLabel,
          key: 'settlement',
          align: 'right',
          render: (_, { settlement }) =>
            settlement === undefined ? (
              ''
            ) : (
              <>
                <div>{money(settlement.outstanding)}</div>
                <LineNote figure>
                  <SettlementStanding status={settlement.status} />
                </LineNote>
              </>
            ),
        },
      ]
    : [];
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.customerLabel,
      key: 'customer',
      render: (_, { customer }) => (
        <LineName>{shared.refLabel(customer.code, customer.name)}</LineName>
      ),
    },
    {
      title: text.invoiceNumberLabel,
      key: 'invoice-number',
      render: (_, line) => (
        <>
          <Typography.Text strong>{line.invoice_number}</Typography.Text>
          <LineNote figure>
            <span>{text.invoiceDateLabel}:</span> <span>{formatDate(line.invoice_date)}</span>
          </LineNote>
          <LineNote figure>
            <span>{text.dueDateLabel}:</span> <span>{formatDate(line.due_date)}</span>
          </LineNote>
        </>
      ),
    },
    {
      title: text.outstandingLabel,
      key: 'outstanding',
      align: 'right',
      render: (_, line) => money(line.outstanding_amount),
    },
    {
      title: text.pph23Label,
      key: 'pph23',
      align: 'right',
      render: (_, line) => money(line.estimated_pph23),
    },
    ...settlementColumns,
  ];
}
