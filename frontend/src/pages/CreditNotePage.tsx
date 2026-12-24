import { Link, getRouteApi } from '@tanstack/react-router';
import { Descriptions, Table, theme, type TableColumnsType } from 'antd';

import { PrintLink } from '../components/PrintLink';
import { BuyerNoteWarning } from '../components/BuyerNoteWarning';
import { DocumentTotals } from '../components/DocumentTotals';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CreditNote, CreditNoteLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { creditNoteAmountColumns } from '../lib/creditNoteColumns';
import { buyerNoteGaps } from '../lib/creditNoteForm';
import { formatAmount, isPositive } from '../lib/money';
import { creditNotes, isPrintable } from '../lib/sourceDocuments';

const text = messages.creditNotes;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/credit-notes/$creditNoteId');

export function CreditNotePage() {
  const { creditNoteId } = route.useParams();
  return (
    <SourceDocumentPage
      document={creditNotes}
      id={creditNoteId}
      fields={creditNoteFields}
      body={(note) => (
        <>
          <BuyerNoteWhileWaiting note={note} />
          <Lines note={note} />
        </>
      )}
      links={(note) =>
        isPrintable(note) && (
          <PrintLink
            to="/print/sales/credit-notes/$creditNoteId"
            params={{ creditNoteId: note.id }}
          />
        )
      }
    />
  );
}

function creditNoteFields(note: CreditNote) {
  return (
    <>
      <Descriptions.Item label={text.customerLabel}>
        {shared.refLabel(note.customer.code, note.customer.name)}
      </Descriptions.Item>
      <Descriptions.Item label={text.invoiceLabel}>
        <Link
          to="/sales/invoices/$salesInvoiceId"
          params={{ salesInvoiceId: note.sales_invoice.id }}
        >
          {note.sales_invoice.number}
        </Link>
        {` (${formatDate(note.sales_invoice.invoice_date)})`}
      </Descriptions.Item>
      <Descriptions.Item label={text.dateLabel}>{formatDate(note.document_date)}</Descriptions.Item>
      <Descriptions.Item label={text.reasonLabel}>{note.reason}</Descriptions.Item>
      {note.buyer_note_number !== undefined && (
        <Descriptions.Item label={text.buyerNoteNumberLabel}>
          {note.buyer_note_number}
        </Descriptions.Item>
      )}
      {note.buyer_note_date !== undefined && (
        <Descriptions.Item label={text.buyerNoteDateLabel}>
          {formatDate(note.buyer_note_date)}
        </Descriptions.Item>
      )}
      <Descriptions.Item label={text.currencyLabel}>
        {text.currencyValue(note.currency.code, note.exchange_rate)}
      </Descriptions.Item>
      {note.notes !== undefined && (
        <Descriptions.Item label={text.notesLabel}>{note.notes}</Descriptions.Item>
      )}
      {note.pph23_correction !== undefined && isPositive(note.pph23_correction) && (
        <Descriptions.Item label={text.pph23CorrectionLabel}>
          {formatAmount(note.pph23_correction, note.currency.minor_unit)}
        </Descriptions.Item>
      )}
      {note.invoice_reduction !== undefined && (
        <Descriptions.Item label={text.reductionLabel}>
          {formatAmount(note.invoice_reduction, note.currency.minor_unit)}
        </Descriptions.Item>
      )}
      {note.credit_amount !== undefined && (
        <Descriptions.Item label={text.creditMadeLabel}>
          {formatAmount(note.credit_amount, note.currency.minor_unit)}
        </Descriptions.Item>
      )}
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

/** The columns of the lines table on the detail page. */
function lineColumns(minorUnit: number): TableColumnsType<CreditNoteLine> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLineLabel,
      key: 'invoice-line',
      render: (_, line) => `${String(line.invoice_line_no)}. ${line.description}`,
    },
    {
      title: text.invoiceLineAmountLabel,
      key: 'invoice-line-amount',
      align: 'right',
      render: (_, line) => money(line.invoice_line_amount),
    },
    ...creditNoteAmountColumns(minorUnit, text),
  ];
}

function Lines({ note }: { note: CreditNote }) {
  const { token } = theme.useToken();
  const minorUnit = note.currency.minor_unit;
  const totals = [
    { id: 'credit-note-subtotal', label: text.subtotalLabel, amount: note.subtotal },
    { id: 'credit-note-dpp', label: text.dppLabel, amount: note.total_dpp },
    { id: 'credit-note-ppn', label: text.ppnLabel, amount: note.total_ppn },
    { id: 'credit-note-total', label: text.totalLabel, amount: note.total, final: true },
  ];
  return (
    <>
      <Table<CreditNoteLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={note.lines}
        pagination={false}
        scroll={{ x: 'max-content' }}
        style={{ marginBottom: token.marginMD }}
      />
      <DocumentTotals rows={totals} minorUnit={minorUnit} />
    </>
  );
}
