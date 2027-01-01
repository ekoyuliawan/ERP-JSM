import { getRouteApi } from '@tanstack/react-router';
import { Table, type TableColumnsType, theme } from 'antd';

import { CompanySignature, hasSignatureDetails } from '../components/CompanySignature';
import { PrintedName, PrintedPage } from '../components/PrintedPage';
import {
  PrintedSourceDocument,
  PrintedTotals,
  SignatureRow,
  VoidedStamp,
  VoucherHeading,
} from '../components/PrintedSourceDocument';
import type { CreditNote, CreditNoteLine, Me } from '../lib/api/client';
import { creditNoteAmountColumns } from '../lib/creditNoteColumns';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { shownAmount } from '../lib/money';
import { ppnCollectedRows } from '../lib/printedPpnCollected';
import { runningWords } from '../lib/printRunning';
import { spellsRupiah } from '../lib/salesInvoicePrint';
import { creditNotes } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.creditNotePrint;
const route = getRouteApi('/print/sales/credit-notes/$creditNoteId');
const signers = [text.preparedBy, text.approvedBy];

function lineColumns(minorUnit: number): TableColumnsType<CreditNoteLine> {
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLineLabel,
      key: 'invoice-line',
      render: (_, line) => (
        <PrintedName>{`${String(line.invoice_line_no)}. ${line.description}`}</PrintedName>
      ),
    },
    ...creditNoteAmountColumns(text, (amount) => shownAmount(amount, minorUnit)),
  ];
}

/** The Nota Kredit as sent to the Pelanggan: A4 portrait, from the posted document. */
function PrintedCreditNote({ note, company }: { note: CreditNote; company: Me['company'] }) {
  const { token } = theme.useToken();
  const minorUnit = note.currency.minor_unit;
  const taxInvoiceNumber = note.invoice_tax.tax_invoice_number;
  const heading = [
    { label: text.numberLabel, value: note.number ?? note.draft_code },
    { label: text.dateLabel, value: formatDate(note.document_date) },
    {
      label: text.customerLabel,
      value: messages.documentForm.refLabel(note.customer.code, note.customer.name),
    },
    {
      label: text.invoiceLabel,
      value: text.invoiceRef(
        note.sales_invoice.number,
        formatDate(note.sales_invoice.invoice_date),
      ),
    },
    ...(taxInvoiceNumber === undefined
      ? []
      : [{ label: text.taxInvoiceLabel, value: taxInvoiceNumber }]),
    ...(note.buyer_note_number === undefined
      ? []
      : [{ label: text.buyerNoteNumberLabel, value: note.buyer_note_number }]),
    ...(note.buyer_note_date === undefined
      ? []
      : [{ label: text.buyerNoteDateLabel, value: formatDate(note.buyer_note_date) }]),
    { label: text.reasonLabel, value: note.reason },
    ...(note.notes === undefined ? [] : [{ label: text.notesLabel, value: note.notes }]),
  ];
  const collected = ppnCollectedRows(note);
  const totals = [
    { label: text.subtotalLabel, amount: note.subtotal },
    { label: text.dppLabel, amount: note.total_dpp },
    { label: text.ppnLabel, amount: note.total_ppn },
    { label: text.totalLabel, amount: note.total, due: collected.length === 0 },
    ...(collected.length === 0
      ? []
      : [...collected, { label: text.netTotalLabel, amount: note.net_total, due: true }]),
  ];
  return (
    <PrintedPage
      orientation="portrait"
      company={company}
      running={runningWords(
        `${text.runningTitle} ${note.number ?? note.draft_code}`,
        note.customer.name,
        note.status === 'VOIDED' && text.voided,
      )}
    >
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {note.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <VoucherHeading items={heading} />
      <Table<CreditNoteLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={note.lines}
        pagination={false}
      />
      <PrintedTotals
        id="printed-credit-note-totals"
        title={text.totalsTitle}
        rows={totals}
        minorUnit={minorUnit}
      />
      {spellsRupiah(note) && (
        <p style={{ marginTop: token.marginMD, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(note.net_total))}
        </p>
      )}
      {hasSignatureDetails(company) ? (
        <CompanySignature company={company} date={note.document_date} />
      ) : (
        <SignatureRow
          signers={signers}
          approval={{ role: text.approvedBy, name: note.trail.approved_by?.name }}
        />
      )}
    </PrintedPage>
  );
}

export function CreditNotePrintPage() {
  const { creditNoteId } = route.useParams();
  return <CreditNotePrint id={creditNoteId} />;
}

/** The print of one document, on its own or among several. */
export function CreditNotePrint({ id }: { id: string }) {
  return (
    <PrintedSourceDocument document={creditNotes} id={id} text={text}>
      {(note, company) => <PrintedCreditNote note={note} company={company} />}
    </PrintedSourceDocument>
  );
}
