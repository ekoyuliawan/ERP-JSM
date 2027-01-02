import { getRouteApi, linkOptions } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';
import { useState } from 'react';

import { AccrualReversalDialog } from '../components/AccrualReversalDialog';
import { Amount } from '../components/Amount';
import { DocumentStatusLabel } from '../components/DocumentStatusLabel';
import { amountFigure, type DocumentFacts } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { RemoveReversalMarkDialog } from '../components/RemoveReversalMarkDialog';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import {
  LineAccount,
  LineCostCenter,
  LineNote,
  SheetFoot,
  SheetLines,
} from '../components/SheetLines';
import { SheetParty } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { VoidBlock } from '../components/VoidBlockedDialog';
import { useMe } from '../hooks/useAuth';
import { useRemoveReversalMark } from '../hooks/useManualJournals';
import type { ManualJournal, ManualJournalLine, ManualJournalLink } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { uncentredResultLines } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, shownAmount, subtractAmounts } from '../lib/money';
import { can } from '../lib/permissions';
import { documentPage, manualJournals } from '../lib/sourceDocuments';

const text = messages.manualJournals;
const shared = messages.documentForm;
const route = getRouteApi('/shell/finance/manual-journals/$manualJournalId');

export function ManualJournalPage() {
  const { manualJournalId } = route.useParams();
  return (
    <SourceDocumentPage
      document={manualJournals}
      id={manualJournalId}
      arrangement={{
        date: (journal) => journal.journal_date,
        lineChecks: (journal) => ({
          uncentred: uncentredResultLines(journal.lines),
        }),
        facts: journalFacts,
        incomplete: (journal) => journal.provisional,
        entryRepeatsSheet: true,
        sheet: (journal) => <JournalSheet journal={journal} />,
        related: (journal) => <ReversalLinks journal={journal} />,
        trailMore: markRemovalSteps,
        useActions: useJournalActions,
      }}
    />
  );
}

/**
 * Salin jurnal, whatever its status, and Buat pembalikan of a posted one that has none, both to a
 * User who may create them; Hapus tanda of one Belum dibalik to a User who may post; and why Void
 * is refused while its reversal stands.
 */
function useJournalActions(journal: ManualJournal): DocumentActions {
  const me = useMe();
  const [reversing, setReversing] = useState(false);
  const [unmarking, setUnmarking] = useState(false);
  const removeMark = useRemoveReversalMark(journal.id);
  const live = journal.reversals?.find((reversal) => reversal.status !== 'VOIDED');
  const voidBlock = live && reversedVoidBlock(live);
  if (me.data === undefined) {
    return { more: [], voidBlock };
  }
  const creates = can(me.data, 'manual_journal.create');
  const reversible =
    journal.status === 'POSTED' && journal.reverses === undefined && live === undefined;
  const unmarkable = can(me.data, 'manual_journal.post') && isUnreversed(journal);
  return {
    more: [
      ...(creates
        ? [
            {
              key: 'copy',
              label: text.copy,
              link: linkOptions({
                to: '/finance/manual-journals/new',
                search: { copy_of: journal.id },
              }),
            },
          ]
        : []),
      ...(creates && reversible
        ? [
            {
              key: 'reverse',
              label: text.reverse,
              onSelect: () => {
                setReversing(true);
              },
            },
          ]
        : []),
      ...(unmarkable
        ? [
            {
              key: 'remove-mark',
              label: text.removeMark,
              danger: true,
              onSelect: () => {
                removeMark.reset();
                setUnmarking(true);
              },
            },
          ]
        : []),
    ],
    // Each stays while open whatever the journal reloads as, to say why it was refused.
    dialogs: (
      <>
        {reversing && (
          <AccrualReversalDialog
            journal={journal}
            onClose={() => {
              setReversing(false);
            }}
          />
        )}
        {unmarking && (
          <RemoveReversalMarkDialog
            number={codeOf(journal)}
            rows={[
              { label: text.dateLabel, value: formatDate(journal.journal_date) },
              { label: text.descriptionLabel, value: journal.description },
              {
                label: text.totalDebitLabel,
                value: formatAmount(journal.total_debit, journal.currency.minor_unit),
              },
            ]}
            onRemove={() => removeMark.mutateAsync()}
            pending={removeMark.isPending}
            error={removeMark.error}
            onClose={() => {
              setUnmarking(false);
            }}
          />
        )}
      </>
    ),
    outcome: { mutation: removeMark, done: unmarking ? undefined : text.markRemovedDone },
    voidBlock,
  };
}

/** The step of Jejak Dokumen that says who removed the mark. */
function markRemovalSteps({
  reversal_mark_removed_at: at,
  reversal_mark_removed_by: by,
}: ManualJournal) {
  return at === undefined || by === undefined ? [] : [{ label: text.markRemovedStep, at, by }];
}

/** Belum dibalik, as the queue and Beranda count it: marked, posted, and no posted reversal. */
function isUnreversed({ reverse_next_month, status, reversals }: ManualJournal): boolean {
  return (
    reverse_next_month &&
    status === 'POSTED' &&
    reversals?.some((reversal) => reversal.status === 'POSTED') !== true
  );
}

/** Why a journal with a reversal that is not voided cannot be voided yet. */
function reversedVoidBlock(reversal: ManualJournalLink): VoidBlock | undefined {
  const { status } = reversal;
  if (status === 'VOIDED') {
    return undefined;
  }
  return {
    title: text.voidReversedTitle,
    help: [text.voidReversedHelp[status]],
    documents: [
      {
        id: reversal.id,
        number: codeOf(reversal),
        page: documentPage(manualJournals, reversal.id),
      },
    ],
  };
}

function codeOf(journal: ManualJournalLink): string {
  return journal.number ?? journal.draft_code;
}

/** The journal it reverses, or the reversals made of it, each with its status. */
function ReversalLinks({ journal }: { journal: ManualJournal }) {
  const entry = (other: ManualJournalLink) => ({
    id: other.id,
    page: documentPage(manualJournals, other.id),
    number: codeOf(other),
    detail: formatDate(other.journal_date),
    note: <DocumentStatusLabel status={other.status} />,
  });
  return (
    <>
      {journal.reverses !== undefined && (
        <RelatedDocuments
          title={text.reversesTitle}
          {...(journal.status === 'DRAFT' && { help: text.reversalKeepsLines })}
          entries={[entry(journal.reverses)]}
        />
      )}
      {journal.reversals !== undefined && (
        <RelatedDocuments
          title={text.reversedByTitle}
          {...(journal.reversals.every(({ status }) => status === 'VOIDED') && {
            help: text.reversalsVoided,
          })}
          entries={journal.reversals.map(entry)}
        />
      )}
    </>
  );
}

/** Whether its totals leave something out: no line yet, or one that is incomplete. */
function totalsProvisional(journal: ManualJournal): boolean {
  return (
    journal.provisional &&
    (journal.lines.length === 0 || journal.lines.some((line) => line.incomplete))
  );
}

/** The labels of the two totals, which say "sementara" while a line is left out of them. */
function totalLabels(journal: ManualJournal) {
  return totalsProvisional(journal)
    ? { debit: text.provisionalTotalDebitLabel, credit: text.provisionalTotalCreditLabel }
    : { debit: text.totalDebitLabel, credit: text.totalCreditLabel };
}

/** Its date and reference, and both totals, which a Draf may still have apart. */
function journalFacts(journal: ManualJournal): DocumentFacts {
  const labels = totalLabels(journal);
  return [
    { label: text.dateLabel, value: formatDate(journal.journal_date) },
    journal.external_reference === undefined
      ? undefined
      : { label: text.referenceLabel, value: journal.external_reference },
    reversalFact(journal),
    { ...amountFigure(labels.debit, journal.total_debit, journal), lead: true },
    amountFigure(labels.credit, journal.total_credit, journal),
  ];
}

/**
 * Of a marked journal: that it is to be reversed, and once posted whether it has been. Of one whose
 * mark was removed, that.
 */
function reversalFact(journal: ManualJournal) {
  const { reverse_next_month, reversals, status } = journal;
  const removed = journal.reversal_mark_removed_at !== undefined;
  if ((!reverse_next_month && !removed) || status === 'VOIDED') {
    return undefined;
  }
  const posted = reversals?.some((reversal) => reversal.status === 'POSTED') === true;
  const standing = isUnreversed(journal)
    ? text.reverseNextMonthWaiting
    : posted
      ? text.reverseNextMonthDone
      : text.reverseNextMonthLabel;
  return {
    label: text.reverseNextMonthHeading,
    value: removed ? text.markRemoved : standing,
  };
}

/** A line with its 1-based place in the journal, which is also its row key. */
interface NumberedLine extends ManualJournalLine {
  no: number;
}

/** The journal as a document: what it is for, each line on its side, and both totals. */
function JournalSheet({ journal }: { journal: ManualJournal }) {
  const minorUnit = journal.currency.minor_unit;
  const labels = totalLabels(journal);
  const apart = compareAmounts(journal.total_debit, journal.total_credit);
  return (
    <>
      <SheetLines<NumberedLine>
        rowKey="no"
        columns={lineColumns(minorUnit)}
        dataSource={journal.lines.map((line, index) => ({ ...line, no: index + 1 }))}
      />
      <SheetFoot
        notes={<SheetParty label={text.descriptionLabel} lines={[journal.description || '–']} />}
        details={<SheetDetails facts={closingFacts(text, manualJournals.label, journal)} />}
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'manual-journal-total-debit',
              label: labels.debit,
              amount: journal.total_debit,
              final: true,
            },
            {
              id: 'manual-journal-total-credit',
              label: labels.credit,
              amount: journal.total_credit,
            },
            // A Draf may still have the two sides apart (ADR 0019).
            ...(apart === 0
              ? []
              : [
                  {
                    id: 'manual-journal-difference',
                    label: text.differenceLabel,
                    amount:
                      apart > 0
                        ? subtractAmounts(journal.total_debit, journal.total_credit)
                        : subtractAmounts(journal.total_credit, journal.total_debit),
                  },
                ]),
          ]}
        />
      </SheetFoot>
    </>
  );
}

function lineColumns(minorUnit: number): TableColumnsType<NumberedLine> {
  return [
    { title: shared.lineNumberLabel, dataIndex: 'no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account, memo, incomplete }) => (
        <>
          <LineAccount account={account} note={memo} />
          {incomplete && <LineNote>{shared.incompleteLabel}</LineNote>}
        </>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) => <LineCostCenter costCenter={cost_center} roomy />,
    },
    ...(['DEBIT', 'CREDIT'] as const).map((side) => ({
      title: text.side[side],
      key: side.toLowerCase(),
      align: 'right' as const,
      fixed: 'end' as const,
      render: (_: unknown, line: NumberedLine) =>
        line.side === side && <Amount shown={shownAmount(line.amount, minorUnit)} />,
    })),
  ];
}
