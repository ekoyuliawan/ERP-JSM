import { getRouteApi } from '@tanstack/react-router';
import { Table, theme } from 'antd';

import { BankReconciliationLoader } from '../components/BankReconciliationLoader';
import { FigureList } from '../components/FigureList';
import { LoadFailed, type LoadFailure } from '../components/LoadFailed';
import { wholeClass } from '../components/pageTable';
import { PrintedLoading, PrintedNotice, PrintedPage } from '../components/PrintedPage';
import { reconciliationLineColumns } from '../components/reconciliationLineColumns';
import { usePageSubject } from '../hooks/usePageSubject';
import type { BankReconciliation, BankReconciliationLine, Me } from '../lib/api/client';
import { formatDate, formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { runningWords } from '../lib/printRunning';

const text = messages.bankReconciliations;
const route = getRouteApi('/print/cash-bank/reconciliations/$bankReconciliationId');

export function BankReconciliationPrintPage() {
  const { bankReconciliationId } = route.useParams();
  const failed = (failure: LoadFailure) => (
    <PrintedNotice title={text.printTitle}>
      <LoadFailed {...failure} />
    </PrintedNotice>
  );
  return (
    <BankReconciliationLoader
      id={bankReconciliationId}
      // The print stands alone without the shell, so it has no title to keep.
      fallback={(failure) =>
        failure === undefined ? <PrintedLoading title={text.printTitle} /> : failed(failure)
      }
    >
      {(reconciliation, me, reloadFailure) =>
        // A print carries no word of its age, so what could not be read again is not printed.
        reloadFailure === undefined ? (
          <PrintedReconciliation reconciliation={reconciliation} company={me.company} />
        ) : (
          failed(reloadFailure)
        )
      }
    </BankReconciliationLoader>
  );
}

interface PrintedReconciliationProps {
  reconciliation: BankReconciliation;
  company: Me['company'];
}

/** The report of the reconciliation for the auditor: the figures, then what is still in transit. */
function PrintedReconciliation({ reconciliation, company }: PrintedReconciliationProps) {
  const { token } = theme.useToken();
  const minorUnit = reconciliation.currency.minor_unit;
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const inTransit = reconciliation.lines.filter((line) => !line.is_ticked);
  usePageSubject(
    text.heading(
      reconciliation.cash_account.code,
      reconciliation.cash_account.name,
      formatDate(reconciliation.statement_date),
    ),
  );
  return (
    <PrintedPage
      orientation="portrait"
      running={runningWords(
        text.printTitle,
        company.legal_name,
        text.printAccount(reconciliation.cash_account.code, reconciliation.cash_account.name),
        // A later sheet of one still in Draf must not read as final.
        `${messages.reports.printAsOf(formatLongDate(reconciliation.statement_date))} (${text.status[reconciliation.status]})`,
      )}
    >
      <header style={{ marginBottom: token.marginLG }}>
        <div style={{ fontSize: token.fontSizeLG, fontWeight: token.fontWeightStrong }}>
          {company.legal_name}
        </div>
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: `${String(token.marginXS)}px 0 0` }}>
          {text.printTitle}
        </h1>
        <div>
          {text.printAccount(reconciliation.cash_account.code, reconciliation.cash_account.name)}
        </div>
        <div>
          {messages.reports.printAsOf(formatLongDate(reconciliation.statement_date))} (
          {text.status[reconciliation.status]})
        </div>
        <div>{messages.reports.printCurrency(reconciliation.currency.code)}</div>
      </header>
      <FigureList
        figures={[
          { label: text.statementBalanceLabel, value: format(reconciliation.statement_balance) },
          { label: text.bookBalanceLabel, value: format(reconciliation.book_balance) },
          { label: text.receiptsInTransitLabel, value: format(reconciliation.receipts_in_transit) },
          { label: text.paymentsInTransitLabel, value: format(reconciliation.payments_in_transit) },
          { label: text.differenceLabel, value: format(reconciliation.difference), strong: true },
        ]}
      />
      <section aria-labelledby="in-transit-title" style={{ marginTop: token.marginLG }}>
        <h2 id="in-transit-title" style={{ fontSize: token.fontSize, margin: 0 }}>
          {text.inTransitTitle}
        </h2>
        <Table<BankReconciliationLine>
          aria-label={text.inTransitTitle}
          rowKey="id"
          size="small"
          columns={reconciliationLineColumns(format, wholeClass, true)}
          dataSource={inTransit}
          pagination={false}
          locale={{ emptyText: text.noInTransit }}
        />
      </section>
    </PrintedPage>
  );
}
