import { getRouteApi } from '@tanstack/react-router';
import { type TableColumnsType, Typography } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigure, KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { closingFacts, SheetHead } from '../components/SheetHead';
import { LineCostCenter, LineName, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetParty } from '../components/SheetParty';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { ManualJournal, ManualJournalLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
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
        figures: journalFigures,
        sheet: (journal) => <JournalSheet journal={journal} />,
      }}
    />
  );
}

/** Both totals, which a Draf may still have apart. */
function journalFigures(journal: ManualJournal): KeyFigures {
  const figure = (label: string, amount: string): KeyFigure => ({
    label,
    value: (
      <Amount
        shown={formatAmount(amount, journal.currency.minor_unit)}
        struck={journal.status === 'VOIDED'}
      />
    ),
  });
  return [
    { ...figure(text.totalDebitLabel, journal.total_debit), lead: true },
    figure(text.totalCreditLabel, journal.total_credit),
  ];
}

/** A line with its 1-based place in the journal, which is also its row key. */
interface NumberedLine extends ManualJournalLine {
  no: number;
}

/** The journal as a document: what it is for, each line on its side, and both totals. */
function JournalSheet({ journal }: { journal: ManualJournal }) {
  const minorUnit = journal.currency.minor_unit;
  const facts = [
    { label: text.dateLabel, value: formatDate(journal.journal_date) },
    { label: text.referenceLabel, value: journal.external_reference },
    ...closingFacts(text, manualJournals.label, journal),
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={<SheetParty label={text.descriptionLabel} lines={[journal.description]} />}
      />
      <SheetLines<NumberedLine>
        rowKey="no"
        columns={lineColumns(minorUnit)}
        dataSource={journal.lines.map((line, index) => ({ ...line, no: index + 1 }))}
      />
      <SheetFoot>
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
      render: (_, { account, memo }) => (
        <LineName>
          <Typography.Text strong>{shared.refLabel(account.code, account.name)}</Typography.Text>
          {memo !== undefined && <div>{memo}</div>}
        </LineName>
      ),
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
