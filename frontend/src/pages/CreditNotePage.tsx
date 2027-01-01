import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { BuyerNoteWarning } from '../components/BuyerNoteWarning';
import { amountFigure, type DocumentFact, type DocumentFacts } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { PrintLink } from '../components/PrintLink';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import { LineName, LineNote, LineText, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { SideSection } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { useJournalPreview } from '../hooks/useSourceDocument';
import type { CreditNote, CreditNoteLine, FieldError } from '../lib/api/client';
import { creditNoteAmountColumns } from '../lib/creditNoteColumns';
import { buyerNoteGaps } from '../lib/creditNoteForm';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, shownAmount } from '../lib/money';
import { creditNotes, isPrintable, salesInvoices, documentPage } from '../lib/sourceDocuments';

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
        party: {
          label: text.customerLabel,
          of: (note) => shared.refLabel(note.customer.code, note.customer.name),
        },
        date: (note) => note.document_date,
        facts: creditNoteFacts,
        incomplete: (note) => note.provisional,
        // Its Posting waits for the buyer's note; its Approval does not.
        refusalNote: (note, refused) =>
          note.approval_state === 'WAITING' && refused.some(isTaxGap)
            ? text.approvableWhileIncomplete
            : undefined,
        sheet: (note) => <CreditNoteSheet note={note} />,
        related: (note) => (
          <>
            <RelatedDocuments
              title={text.invoiceLabel}
              entries={[
                {
                  id: note.sales_invoice.id,
                  page: documentPage(salesInvoices, note.sales_invoice.id),
                  number: note.sales_invoice.number,
                  detail: formatDate(note.sales_invoice.invoice_date),
                },
              ]}
            />
            {note.pph23_correction !== undefined && isPositive(note.pph23_correction) && (
              <SideSection title={text.pph23CorrectionLabel}>
                <Amount shown={formatAmount(note.pph23_correction, note.currency.minor_unit)} />
              </SideSection>
            )}
          </>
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

/** Whether its totals leave something out: no line yet, or one that is incomplete. */
function totalsProvisional(note: CreditNote): boolean {
  return note.provisional && (note.lines.length === 0 || note.lines.some((l) => l.incomplete));
}

/** The label of its Total, which says "sementara" while a line is left out of it. */
function totalLabel(note: CreditNote): string {
  return totalsProvisional(note) ? shared.provisionalTotalLabel : text.totalLabel;
}

/** What leads it: its Total, or Nilai ke piutang when the Pelanggan collects the PPN. */
function leadFigure(note: CreditNote) {
  if (!note.ppn_collected_by_customer) {
    return { label: totalLabel(note), amount: note.total };
  }
  return {
    label: totalsProvisional(note) ? text.provisionalNetTotalLabel : text.netTotalLabel,
    amount: note.net_total,
  };
}

/** Its leading figure, and once posted how much comes off the invoice and how much becomes Kredit Pelanggan. */
function creditNoteFacts(note: CreditNote): DocumentFacts {
  const lead = leadFigure(note);
  const share = (label: string, amount: string | undefined): DocumentFact | undefined =>
    amount === undefined
      ? undefined
      : {
          label,
          money: true,
          value: <Amount shown={formatAmount(amount, note.currency.minor_unit)} />,
        };
  return [
    { label: text.dateLabel, value: formatDate(note.document_date) },
    { ...amountFigure(lead.label, lead.amount, note), lead: true },
    share(text.reductionLabel, note.invoice_reduction),
    share(text.creditMadeLabel, note.credit_amount),
  ];
}

/** The Nota Kredit as a document: its Customer, its reason and the buyer's note, lines, totals. */
function CreditNoteSheet({ note }: { note: CreditNote }) {
  const minorUnit = note.currency.minor_unit;
  const facts = [
    { label: text.reasonLabel, value: note.reason || '–' },
    { label: text.buyerNoteNumberLabel, value: note.buyer_note_number },
    {
      label: text.buyerNoteDateLabel,
      value: note.buyer_note_date === undefined ? undefined : formatDate(note.buyer_note_date),
    },
    ...closingFacts(text, creditNotes.label, note),
  ];
  return (
    <>
      <BuyerNoteWhileWaiting note={note} />
      <SheetLines<CreditNoteLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={note.lines}
      />
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={note.notes} />}
        details={<SheetDetails facts={facts} />}
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            { id: 'credit-note-subtotal', label: text.subtotalLabel, amount: note.subtotal },
            { id: 'credit-note-dpp', label: text.dppLabel, amount: note.total_dpp },
            { id: 'credit-note-ppn', label: text.ppnLabel, amount: note.total_ppn },
            { id: 'credit-note-total', label: totalLabel(note), amount: note.total, final: true },
            ...(note.ppn_collected_by_customer
              ? [
                  {
                    id: 'credit-note-ppn-collected',
                    label: text.ppnCollectedLabel,
                    amount: note.ppn_collected,
                  },
                  { id: 'credit-note-net-total', ...leadFigure(note) },
                ]
              : []),
          ]}
        />
      </SheetFoot>
    </>
  );
}

const isTaxGap = ({ code }: FieldError) => code === 'CREDIT_NOTE_TAX_INCOMPLETE';

/**
 * The warning while the Nota Kredit still waits for the buyer's note: once it is POSTED it is
 * complete. Not where the journal preview of a Diajukan one gives the same reasons (#710).
 */
function BuyerNoteWhileWaiting({ note }: { note: CreditNote }) {
  const submitted = note.status === 'SUBMITTED';
  const preview = useJournalPreview(creditNotes, note, { enabled: submitted });
  if (note.status !== 'DRAFT' && !submitted) {
    return null;
  }
  const answer = preview.isError ? undefined : preview.data;
  // Until the preview answers, lest the warning show and then leave.
  if (submitted && answer === undefined && preview.errorUpdatedAt === 0) {
    return null;
  }
  if (answer !== undefined && 'refused' in answer && answer.refused.some(isTaxGap)) {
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
  const money = (amount: string | undefined) => <Amount shown={shownAmount(amount, minorUnit)} />;
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.invoiceLineLabel,
      key: 'invoice-line',
      render: (_, line) => (
        <>
          <LineName>
            <LineText text={`${String(line.invoice_line_no)}. ${line.description}`} />
          </LineName>
          {line.incomplete && <LineNote>{shared.incompleteLabel}</LineNote>}
        </>
      ),
    },
    {
      title: text.invoiceLineAmountLabel,
      key: 'invoice-line-amount',
      align: 'right',
      render: (_, line) => money(line.invoice_line_amount),
    },
    ...creditNoteAmountColumns(text, money),
  ];
}
