import { getRouteApi } from '@tanstack/react-router';
import { Flex, Table, type TableColumnsType, theme } from 'antd';

import { PrintedPage } from '../components/PrintedPage';
import {
  CompanyLetterhead,
  PrintedSourceDocument,
  SignatureRow,
  VoidedStamp,
  VoucherHeading,
} from '../components/PrintedSourceDocument';
import type { CreditNote, CreditNoteLine, Me } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { creditNotes } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.creditNotePrint;
const route = getRouteApi('/print/sales/credit-notes/$creditNoteId');
const signers = [text.preparedBy, text.approvedBy];

function lineColumns(minorUnit: number): TableColumnsType<CreditNoteLine> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLineLabel,
      key: 'invoice-line',
      render: (_, line) => `${String(line.invoice_line_no)}. ${line.description}`,
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, line) => money(line.amount),
    },
    {
      title: text.dppLabel,
      key: 'dpp',
      align: 'right',
      render: (_, line) => money(line.dpp_amount),
    },
    {
      title: text.ppnLabel,
      key: 'ppn',
      align: 'right',
      render: (_, line) => money(line.ppn_amount),
    },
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
  const totals = [
    { label: text.subtotalLabel, amount: note.subtotal },
    { label: text.dppLabel, amount: note.total_dpp },
    { label: text.ppnLabel, amount: note.total_ppn },
    { label: text.totalLabel, amount: note.total },
  ];
  return (
    <PrintedPage orientation="portrait">
      <CompanyLetterhead company={company} />
      <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
      {note.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
      <VoucherHeading items={heading} />
      <Table<CreditNoteLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={note.lines}
        pagination={false}
      />
      <Flex justify="end">
        <section aria-labelledby="printed-credit-note-totals" style={{ marginTop: token.marginMD }}>
          <h2 id="printed-credit-note-totals" style={{ position: 'absolute', left: -10000 }}>
            {text.totalsTitle}
          </h2>
          <table>
            <tbody>
              {totals.map(({ label, amount }) => (
                <tr key={label}>
                  <th scope="row" style={{ textAlign: 'left', paddingRight: token.paddingLG }}>
                    {label}
                  </th>
                  <td style={{ textAlign: 'right' }}>{formatAmount(amount, minorUnit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </Flex>
      {/* Terbilang is spelled in Rupiah, so only an IDR document gets it (ADR 0009). */}
      {note.currency.code === 'IDR' && (
        <p style={{ marginTop: token.marginMD, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(note.total))}
        </p>
      )}
      <SignatureRow signers={signers} />
    </PrintedPage>
  );
}

export function CreditNotePrintPage() {
  const { creditNoteId } = route.useParams();
  return (
    <PrintedSourceDocument document={creditNotes} id={creditNoteId} text={text}>
      {(note, company) => <PrintedCreditNote note={note} company={company} />}
    </PrintedSourceDocument>
  );
}
