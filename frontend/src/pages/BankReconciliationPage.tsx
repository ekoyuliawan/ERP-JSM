import { getRouteApi } from '@tanstack/react-router';
import { Alert, Button, Checkbox, Input, type TableColumnsType, theme } from 'antd';
import { useState } from 'react';

import { BankReconciliationLoader } from '../components/BankReconciliationLoader';
import { BankReconciliationStatusLabel } from '../components/BankReconciliationStatusLabel';
import { DocumentSheet } from '../components/DocumentSheet';
import { FigureList } from '../components/FigureList';
import { LoadFailed, type LoadFailure } from '../components/LoadFailed';
import { wholeClass } from '../components/pageTable';
import { PrintLink } from '../components/PrintLink';
import { RequiredMark } from '../components/RequiredMark';
import { SaveErrors } from '../components/SaveErrors';
import { SheetLines } from '../components/SheetLines';
import { SideSection } from '../components/SideSection';
import { SuccessMessage } from '../components/SuccessMessage';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { Loading, Unavailable } from '../components/Unavailable';
import { reconciliationLineColumns } from '../components/reconciliationLineColumns';
import { useActionFocus } from '../hooks/useActionFocus';
import { useChangeBankReconciliation } from '../hooks/useBankReconciliations';
import { usePageSubject } from '../hooks/usePageSubject';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { BankReconciliation, BankReconciliationLine, Me } from '../lib/api/client';
import { VersionConflictError } from '../lib/api/errors';
import {
  figuresOf,
  orderedTicks,
  parseSignedAmount,
  sameTicks,
  tickedIdsOf,
} from '../lib/bankReconciliation';
import { formatDate, formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, subtractAmounts } from '../lib/money';
import { can } from '../lib/permissions';

const text = messages.bankReconciliations;
const route = getRouteApi('/shell/cash-bank/reconciliations/$bankReconciliationId');

export function BankReconciliationPage() {
  const { bankReconciliationId } = route.useParams();
  // Keyed by id, so what was said about one reconciliation does not follow to another.
  return <KeyedReconciliation key={bankReconciliationId} id={bankReconciliationId} />;
}

function KeyedReconciliation({ id }: { id: string }) {
  // Held above the Workspace, which starts again on a new status and would forget what did that.
  const change = useChangeBankReconciliation();
  // Keyed by status, not version: what the User ticked survives a save, which only brings the
  // page's data up to it, and starts again when the reconciliation is completed or reopened.
  return (
    <BankReconciliationLoader
      id={id}
      fallback={(failure) =>
        failure === undefined ? (
          <Loading title={text.title} framed />
        ) : (
          <Unavailable
            title={text.title}
            framed
            {...failure}
            back={{ to: '/cash-bank/reconciliations' }}
            backLabel={messages.sourceDocument(text.title).backToList}
          />
        )
      }
    >
      {(reconciliation, me, reloadFailure) => (
        <Workspace
          key={`${reconciliation.id}-${reconciliation.status}`}
          reconciliation={reconciliation}
          me={me}
          reloadFailure={reloadFailure}
          change={change}
        />
      )}
    </BankReconciliationLoader>
  );
}

interface WorkspaceProps {
  reconciliation: BankReconciliation;
  me: Me;
  /** Why it could not be loaded again, if it could not. */
  reloadFailure: LoadFailure | undefined;
  change: ReturnType<typeof useChangeBankReconciliation>;
}

function Workspace({ reconciliation, me, reloadFailure, change }: WorkspaceProps) {
  const { token } = theme.useToken();
  const minorUnit = reconciliation.currency.minor_unit;
  const isDraft = reconciliation.status === 'DRAFT';
  const editable = isDraft && can(me, 'bank_reconciliation.create');
  const heading = text.heading(
    reconciliation.cash_account.code,
    reconciliation.cash_account.name,
    formatDate(reconciliation.statement_date),
  );
  usePageSubject(heading);
  const { sentFrom, mayFocus } = useActionFocus();
  // Held only once touched here: until then the page shows what a reload brings.
  const [editedTicks, setEditedTicks] = useState<ReadonlySet<string>>();
  const [editedBalance, setEditedBalance] = useState<string>();
  const ticked = editedTicks ?? tickedIdsOf(reconciliation.lines);
  const balanceText = editedBalance ?? formatAmount(reconciliation.statement_balance, minorUnit);

  const statementBalance = parseSignedAmount(balanceText);
  const figures =
    statementBalance === null
      ? undefined
      : figuresOf(reconciliation.lines, ticked, reconciliation.book_balance, statementBalance);
  const dirty =
    statementBalance !== null &&
    (!sameTicks(ticked, tickedIdsOf(reconciliation.lines)) ||
      subtractAmounts(statementBalance, reconciliation.statement_balance) !== '0');
  const changes =
    statementBalance === null
      ? undefined
      : {
          statement_date: reconciliation.statement_date,
          statement_balance: statementBalance,
          ticked_line_ids: orderedTicks(reconciliation.lines, ticked),
        };
  // A balance that cannot be read as a number is typed input too, though it cannot be saved.
  const unsaved = useUnsavedChanges(editable && (statementBalance === null || dirty), {
    savedInPlace: change.isSuccess,
  });
  const balanced = figures?.difference === '0';
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const differenceTone = figures === undefined ? undefined : balanced ? 'success' : 'error';
  const difference = figures === undefined ? '' : format(figures.difference);

  const columns: TableColumnsType<BankReconciliationLine> = [
    {
      title: text.tickedColumn,
      key: 'ticked',
      width: 80,
      render: (_, { id, source_number, amount }) => (
        <Checkbox
          aria-label={text.tickLine(source_number, format(amount))}
          checked={ticked.has(id)}
          disabled={!editable || change.isPending}
          onChange={(event) => {
            setEditedTicks((current) => {
              const next = new Set(current ?? ticked);
              if (event.target.checked) {
                next.add(id);
              } else {
                next.delete(id);
              }
              return next;
            });
          }}
        />
      ),
    },
    ...reconciliationLineColumns(format, wholeClass),
  ];

  // Selesai or Buka kembali went through, and the page still shows what it made of it.
  const transitioned =
    change.isSuccess &&
    change.variables.action !== 'save' &&
    change.data.version === reconciliation.version;
  // A failure is news of the reconciliation as it was acted on. Once a reload shows another status,
  // only a conflict still explains it: "failed, try again" would contradict the page.
  const failure =
    change.error instanceof VersionConflictError ||
    change.variables?.current.status === reconciliation.status
      ? change.error
      : null;

  const complete = () => {
    sentFrom();
    change.mutate({
      action: 'complete',
      current: reconciliation,
      unsaved: dirty ? changes : undefined,
    });
  };

  const actions = (
    <>
      <PrintLink
        to="/print/cash-bank/reconciliations/$bankReconciliationId"
        params={{ bankReconciliationId: reconciliation.id }}
      />
      {editable && (
        <Button
          disabled={!dirty}
          loading={change.isPending && change.variables.action === 'save'}
          onClick={() => {
            if (changes !== undefined) {
              change.mutate({ action: 'save', current: reconciliation, body: changes });
            }
          }}
        >
          {text.save}
        </Button>
      )}
      {isDraft && can(me, 'bank_reconciliation.post') && (
        <Button
          type="primary"
          disabled={!balanced || change.isPending}
          loading={change.isPending && change.variables.action === 'complete'}
          onClick={complete}
        >
          {text.complete}
        </Button>
      )}
      {!isDraft && can(me, 'bank_reconciliation.void') && (
        <Button
          loading={change.isPending && change.variables.action === 'reopen'}
          onClick={() => {
            sentFrom();
            change.mutate({ action: 'reopen', current: reconciliation });
          }}
        >
          {text.reopen}
        </Button>
      )}
    </>
  );

  const notices = (
    <>
      <UnsavedChangesDialog changes={unsaved} />
      {reloadFailure !== undefined && (
        <LoadFailed {...reloadFailure} style={{ marginBottom: token.marginMD }} />
      )}
      <SaveErrors
        error={failure}
        fields={[]}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
        // A save that fails keeps the focus it always took; only an action is walked away from.
        mayFocus={change.variables?.action === 'save' ? undefined : mayFocus}
      />
      {transitioned && <SuccessMessage message={isDraft ? text.reopened : text.completed} />}
      {reconciliation.completed_by !== undefined && reconciliation.completed_at !== undefined && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.completedBy(
            reconciliation.completed_by.name,
            formatDateTime(reconciliation.completed_at),
          )}
        />
      )}
      {dirty && (
        <Alert type="info" showIcon style={{ marginBottom: token.marginMD }} title={text.unsaved} />
      )}
    </>
  );

  const summary = (
    <SideSection title={text.summaryTitle}>
      <FigureList
        figures={[
          { label: text.bookBalanceLabel, value: format(reconciliation.book_balance) },
          {
            label: text.receiptsInTransitLabel,
            value: figures === undefined ? '' : format(figures.receiptsInTransit),
          },
          {
            label: text.paymentsInTransitLabel,
            value: figures === undefined ? '' : format(figures.paymentsInTransit),
          },
          {
            label: text.statementPerBooksLabel,
            value: figures === undefined ? '' : format(figures.statementPerBooks),
          },
          {
            label: text.differenceLabel,
            value: difference,
            strong: true,
            ...(differenceTone === undefined ? {} : { tone: differenceTone }),
          },
        ]}
      />
      {isDraft && (
        <p style={{ color: token.colorTextSecondary, marginBottom: 0, marginTop: token.marginSM }}>
          {text.differenceHelp}
        </p>
      )}
    </SideSection>
  );

  return (
    <DocumentSheet
      title={heading}
      standing={<BankReconciliationStatusLabel status={reconciliation.status} />}
      facts={[
        {
          money: true,
          label: text.differenceLabel,
          value: difference,
          lead: true,
          wrong: figures !== undefined && !balanced,
        },
        {
          money: true,
          label: text.statementBalanceLabel,
          value: statementBalance === null ? '' : format(statementBalance),
        },
        {
          money: true,
          label: text.bookBalanceLabel,
          value: format(reconciliation.book_balance),
        },
      ]}
      actions={actions}
      notices={notices}
      aside={summary}
      // What is in transit is read while ticking.
      asideStays
    >
      <div style={{ padding: token.paddingLG }}>
        <label htmlFor="reconciliation-statement-balance">
          {text.statementBalanceLabel}
          {editable && <RequiredMark />}
        </label>
        <div style={{ maxWidth: token.controlHeight * 8, marginBottom: token.marginLG }}>
          <Input
            id="reconciliation-statement-balance"
            inputMode="decimal"
            required={editable}
            style={{ textAlign: 'end' }}
            value={balanceText}
            readOnly={!editable}
            status={statementBalance === null ? 'error' : ''}
            aria-invalid={statementBalance === null}
            aria-describedby={
              statementBalance === null ? 'reconciliation-balance-error' : undefined
            }
            onChange={(event) => {
              setEditedBalance(event.target.value);
            }}
            onBlur={() => {
              if (editedBalance !== undefined && statementBalance !== null) {
                setEditedBalance(format(statementBalance));
              }
            }}
          />
          {statementBalance === null && (
            <div
              id="reconciliation-balance-error"
              role="alert"
              style={{ color: token.colorErrorText }}
            >
              {text.statementBalanceInvalid}
            </div>
          )}
        </div>
        <section aria-labelledby="reconciliation-lines">
          <h2 id="reconciliation-lines" style={{ fontSize: token.fontSizeHeading5, marginTop: 0 }}>
            {text.linesTitle}
          </h2>
          <SheetLines<BankReconciliationLine>
            rowKey="id"
            label={text.linesTitle}
            // Ticked against a bank statement: every line is needed.
            collapsible={false}
            columns={columns}
            dataSource={reconciliation.lines}
            locale={{ emptyText: text.noLines }}
          />
        </section>
      </div>
    </DocumentSheet>
  );
}
