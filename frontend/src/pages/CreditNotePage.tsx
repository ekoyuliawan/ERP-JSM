import { ReceiptIcon } from '@phosphor-icons/react/dist/csr/Receipt';
import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { BuyerNoteWarning } from '../components/BuyerNoteWarning';
import type { KeyFigure, KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { PrintLink } from '../components/PrintLink';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { SheetHead } from '../components/SheetHead';
import { LineName, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { SideNote } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CreditNote, CreditNoteLine } from '../lib/api/client';
import { creditNoteAmounts } from '../lib/creditNoteColumns';
import { buyerNoteGaps } from '../lib/creditNoteForm';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive } from '../lib/money';
import { creditNotes, isPrintable, salesInvoices } from '../lib/sourceDocuments';

const text = messages.creditNotes;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/credit-notes/$creditNoteId');

export function CreditNotePage() {
  const { creditNoteId } = route.useParams();
  return (
    <SourceDocumentPage
      document={creditNotes}
      id={creditNoteId}
      arrangement={{
        party: (note) => shared.refLabel(note.customer.code, note.customer.name),
        figures: creditNoteFigures,
        sheet: (note) => <CreditNoteSheet note={note} />,
        related: (note) => (
          <RelatedDocuments
            title={text.invoiceLabel}
            entries={[
              {
                id: note.sales_invoice.id,
                icon: ReceiptIcon,
                link: salesInvoices.routes.detail(note.sales_invoice.id),
                number: note.sales_invoice.number,
                detail: formatDate(note.sales_invoice.invoice_date),
              },
            ]}
          />
        ),
        afterTrail: (note) =>
          note.pph23_correction !== undefined &&
          isPositive(note.pph23_correction) && (
            <SideNote>
              <span>{text.pph23CorrectionLabel}</span>
              <span>
                <Amount shown={formatAmount(note.pph23_correction, note.currency.minor_unit)} />
              </span>
            </SideNote>
          ),
        useActions: useCreditNoteActions,
      }}
    />
  );
}

function useCreditNoteActions(note: CreditNote): DocumentActions {
  return {
    more: [],
    buttons: isPrintable(note) && (
      <PrintLink to="/print/sales/credit-notes/$creditNoteId" params={{ creditNoteId: note.id }} />
    ),
  };
}

/** Its Total, and once posted how much comes off the invoice and how much becomes Kredit Pelanggan. */
function creditNoteFigures(note: CreditNote): KeyFigures {
  const money = (amount: string) => formatAmount(amount, note.currency.minor_unit);
  const share = (label: string, amount: string | undefined): KeyFigure | undefined =>
    amount === undefined ? undefined : { label, value: <Amount shown={money(amount)} /> };
  return [
    {
      label: text.totalLabel,
      lead: true,
      value: <Amount shown={money(note.total)} struck={note.status === 'VOIDED'} />,
    },
    share(text.reductionLabel, note.invoice_reduction),
    share(text.creditMadeLabel, note.credit_amount),
  ];
}

/** The Nota Kredit as a document: its Customer, its reason and the buyer's note, lines, totals. */
function CreditNoteSheet({ note }: { note: CreditNote }) {
  const minorUnit = note.currency.minor_unit;
  const facts = [
    { label: text.dateLabel, value: formatDate(note.document_date) },
    { label: text.reasonLabel, value: note.reason },
    { label: text.buyerNoteNumberLabel, value: note.buyer_note_number },
    {
      label: text.buyerNoteDateLabel,
      value: note.buyer_note_date === undefined ? undefined : formatDate(note.buyer_note_date),
    },
    {
      label: text.currencyLabel,
      value: text.currencyValue(note.currency.code, note.exchange_rate),
    },
    // Before Posting the title carries the Kode itself.
    {
      label: messages.sourceDocument(creditNotes.label).codeLabel,
      value: note.number === undefined ? undefined : note.draft_code,
    },
  ];
  return (
    <>
      <BuyerNoteWhileWaiting note={note} />
      <SheetHead
        facts={facts}
        party={<SheetParty label={text.customerLabel} name={note.customer.name} />}
      />
      <SheetLines<CreditNoteLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={note.lines}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={note.notes} />
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            { id: 'credit-note-subtotal', label: text.subtotalLabel, amount: note.subtotal },
            { id: 'credit-note-dpp', label: text.dppLabel, amount: note.total_dpp },
            { id: 'credit-note-ppn', label: text.ppnLabel, amount: note.total_ppn },
            { id: 'credit-note-total', label: text.totalLabel, amount: note.total, final: true },
          ]}
        />
      </SheetFoot>
    </>
  );
}

/** The warning while the Nota Kredit still waits for the buyer's note: once it is POSTED it is complete. */
function BuyerNoteWhileWaiting({ note }: { note: CreditNote }) {
  if (note.status !== 'DRAFT' && note.status !== 'SUBMITTED') {
    return null;
  }
  return (
    <BuyerNoteWarning
      gaps={buyerNoteGaps(note.invoice_tax, {
        document_date: note.document_date,
        buyer_note_number: note.buyer_note_number ?? '',
        buyer_note_date: note.buyer_note_date ?? '',
      })}
    />
  );
}

function lineColumns(minorUnit: number): TableColumnsType<CreditNoteLine> {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLineLabel,
      key: 'invoice-line',
      render: (_, line) => (
        <LineName>{`${String(line.invoice_line_no)}. ${line.description}`}</LineName>
      ),
    },
    {
      title: text.invoiceLineAmountLabel,
      key: 'invoice-line-amount',
      align: 'right',
      render: (_, line) => money(line.invoice_line_amount),
    },
    ...creditNoteAmounts(text).map(({ key, label, amountOf }) => ({
      title: label,
      key,
      align: 'right' as const,
      render: (_: unknown, line: CreditNoteLine) => money(amountOf(line)),
    })),
  ];
}
