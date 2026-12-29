import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { amountFigure, type DocumentFacts } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import { LineAccount, LineCostCenter, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetParty } from '../components/SheetParty';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { ManualJournal, ManualJournalLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { uncentredResultLines } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { manualJournals } from '../lib/sourceDocuments';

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
        sheet: (journal) => <JournalSheet journal={journal} />,
      }}
    />
  );
}

/** Its date and reference, and both totals, which a Draf may still have apart. */
function journalFacts(journal: ManualJournal): DocumentFacts {
  return [
    { label: text.dateLabel, value: formatDate(journal.journal_date) },
    journal.external_reference === undefined
      ? undefined
      : { label: text.referenceLabel, value: journal.external_reference },
    { ...amountFigure(text.totalDebitLabel, journal.total_debit, journal), lead: true },
    amountFigure(text.totalCreditLabel, journal.total_credit, journal),
  ];
}

/** A line with its 1-based place in the journal, which is also its row key. */
interface NumberedLine extends ManualJournalLine {
  no: number;
}

/** The journal as a document: what it is for, each line on its side, and both totals. */
function JournalSheet({ journal }: { journal: ManualJournal }) {
  const minorUnit = journal.currency.minor_unit;
  return (
    <>
      <SheetLines<NumberedLine>
        rowKey="no"
        columns={lineColumns(minorUnit)}
        dataSource={journal.lines.map((line, index) => ({ ...line, no: index + 1 }))}
      />
      <SheetFoot
        notes={<SheetParty label={text.descriptionLabel} lines={[journal.description]} />}
        details={<SheetDetails facts={closingFacts(text, manualJournals.label, journal)} />}
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'manual-journal-total-debit',
              label: text.totalDebitLabel,
              amount: journal.total_debit,
              final: true,
            },
            {
              id: 'manual-journal-total-credit',
              label: text.totalCreditLabel,
              amount: journal.total_credit,
            },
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
      render: (_, { account, memo }) => <LineAccount account={account} note={memo} />,
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) => <LineCostCenter costCenter={cost_center} />,
    },
    ...(['DEBIT', 'CREDIT'] as const).map((side) => ({
      title: text.side[side],
      key: side.toLowerCase(),
      align: 'right' as const,
      fixed: 'end' as const,
      render: (_: unknown, line: NumberedLine) =>
        line.side === side && <Amount shown={formatAmount(line.amount, minorUnit)} />,
    })),
  ];
}
