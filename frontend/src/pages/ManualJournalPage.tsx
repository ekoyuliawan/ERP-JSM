import { getRouteApi } from '@tanstack/react-router';
import { Descriptions, Table, type TableColumnsType } from 'antd';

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
      fields={journalFields}
      body={journalLines}
    />
  );
}

function journalFields(journal: ManualJournal) {
  return (
    <>
      <Descriptions.Item label={text.dateLabel}>
        {formatDate(journal.journal_date)}
      </Descriptions.Item>
      <Descriptions.Item label={text.currencyLabel}>
        {text.currencyValue(journal.currency.code, journal.exchange_rate)}
      </Descriptions.Item>
      <Descriptions.Item label={text.descriptionLabel}>{journal.description}</Descriptions.Item>
      {journal.external_reference !== undefined && (
        <Descriptions.Item label={text.referenceLabel}>
          {journal.external_reference}
        </Descriptions.Item>
      )}
    </>
  );
}

/** A line with its 1-based place in the journal, which is also its row key. */
interface NumberedLine extends ManualJournalLine {
  no: number;
}

function lineColumns(minorUnit: number): TableColumnsType<NumberedLine> {
  const amountOn = (line: NumberedLine, side: ManualJournalLine['side']) =>
    line.side === side ? formatAmount(line.amount, minorUnit) : '';
  return [
    { title: shared.lineNumberLabel, dataIndex: 'no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account }) => shared.refLabel(account.code, account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : shared.refLabel(cost_center.code, cost_center.name),
    },
    { title: text.memoLabel, dataIndex: 'memo', key: 'memo' },
    ...(['DEBIT', 'CREDIT'] as const).map((side) => ({
      title: text.side[side],
      key: side.toLowerCase(),
      align: 'right' as const,
      render: (_: unknown, line: NumberedLine) => amountOn(line, side),
    })),
  ];
}

function journalLines(journal: ManualJournal) {
  const minorUnit = journal.currency.minor_unit;
  return (
    <Table<NumberedLine>
      rowKey="no"
      columns={lineColumns(minorUnit)}
      dataSource={journal.lines.map((line, index) => ({ ...line, no: index + 1 }))}
      pagination={false}
      summary={() => (
        <Table.Summary.Row>
          <Table.Summary.Cell index={0} colSpan={4}>
            {text.totalDebitLabel} / {text.totalCreditLabel}
          </Table.Summary.Cell>
          <Table.Summary.Cell index={4} align="right">
            {formatAmount(journal.total_debit, minorUnit)}
          </Table.Summary.Cell>
          <Table.Summary.Cell index={5} align="right">
            {formatAmount(journal.total_credit, minorUnit)}
          </Table.Summary.Cell>
        </Table.Summary.Row>
      )}
    />
  );
}
