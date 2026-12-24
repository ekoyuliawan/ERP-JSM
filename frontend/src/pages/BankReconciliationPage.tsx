import { getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Flex,
  Input,
  Table,
  type TableColumnsType,
  Tag,
  theme,
} from 'antd';
import { useState } from 'react';

import { BankReconciliationLoader } from '../components/BankReconciliationLoader';
import { FigureList } from '../components/FigureList';
import { PrintLink } from '../components/PrintLink';
import { SaveErrors } from '../components/SaveErrors';
import { reconciliationLineColumns } from '../components/reconciliationLineColumns';
import { useChangeBankReconciliation } from '../hooks/useBankReconciliations';
import { usePageSubject } from '../hooks/usePageSubject';
import type { BankReconciliation, BankReconciliationLine, Me } from '../lib/api/client';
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
  // Keyed by status, not version: what the User ticked survives a save, which only brings the
  // page's data up to it, and starts again when the reconciliation is completed or reopened.
  return (
    <BankReconciliationLoader id={bankReconciliationId}>
      {(reconciliation, me) => (
        <Workspace
          key={`${reconciliation.id}-${reconciliation.status}`}
          reconciliation={reconciliation}
          me={me}
        />
      )}
    </BankReconciliationLoader>
  );
}

interface WorkspaceProps {
  reconciliation: BankReconciliation;
  me: Me;
}

function Workspace({ reconciliation, me }: WorkspaceProps) {
  const { token } = theme.useToken();
  const change = useChangeBankReconciliation();
  const minorUnit = reconciliation.currency.minor_unit;
  const isDraft = reconciliation.status === 'DRAFT';
  const editable = isDraft && can(me, 'bank_reconciliation.create');
  const heading = text.heading(
    reconciliation.cash_account.code,
    reconciliation.cash_account.name,
    formatDate(reconciliation.statement_date),
  );
  usePageSubject(heading);
  const [ticked, setTicked] = useState(() => tickedIdsOf(reconciliation.lines));
  const [balanceText, setBalanceText] = useState(() =>
    formatAmount(reconciliation.statement_balance, minorUnit),
  );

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
  const balanced = figures?.difference === '0';
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const differenceTone = figures === undefined ? undefined : balanced ? 'success' : 'error';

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
            setTicked((current) => {
              const next = new Set(current);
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
    ...reconciliationLineColumns(format),
  ];

  const complete = () => {
    change.mutate({
      action: 'complete',
      current: reconciliation,
      unsaved: dirty ? changes : undefined,
    });
  };

  return (
    <Card
      title={
        <Flex align="center" gap={token.marginSM} wrap>
          <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{heading}</h1>
          <Tag color={isDraft ? 'default' : 'success'}>{text.status[reconciliation.status]}</Tag>
        </Flex>
      }
      extra={
        <Flex gap={token.marginSM} wrap>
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
              loading={change.isPending}
              onClick={() => {
                change.mutate({ action: 'reopen', current: reconciliation });
              }}
            >
              {text.reopen}
            </Button>
          )}
        </Flex>
      }
    >
      <SaveErrors
        error={change.error}
        fields={[]}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      {reconciliation.completed_by !== undefined && reconciliation.completed_at !== undefined && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.completedBy(
            reconciliation.completed_by.email,
            formatDateTime(reconciliation.completed_at),
          )}
        />
      )}
      {dirty && (
        <Alert type="info" showIcon style={{ marginBottom: token.marginMD }} title={text.unsaved} />
      )}
      <Flex gap={token.marginLG} wrap align="start">
        <section aria-labelledby="reconciliation-lines" style={{ flex: '1 1 520px', minWidth: 0 }}>
          <h2 id="reconciliation-lines" style={{ fontSize: token.fontSizeLG, marginTop: 0 }}>
            {text.linesTitle}
          </h2>
          <Table<BankReconciliationLine>
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={reconciliation.lines}
            pagination={false}
            locale={{ emptyText: text.noLines }}
          />
        </section>
        <aside
          aria-labelledby="reconciliation-summary"
          style={{ flex: '0 1 340px', minWidth: 280, position: 'sticky', top: token.marginMD }}
        >
          <h2 id="reconciliation-summary" style={{ fontSize: token.fontSizeLG, marginTop: 0 }}>
            {text.summaryTitle}
          </h2>
          <label htmlFor="reconciliation-statement-balance">{text.statementBalanceLabel}</label>
          <Input
            id="reconciliation-statement-balance"
            inputMode="decimal"
            style={{ textAlign: 'end', marginBottom: token.marginMD }}
            value={balanceText}
            readOnly={!editable}
            status={statementBalance === null ? 'error' : ''}
            aria-invalid={statementBalance === null}
            aria-describedby={
              statementBalance === null ? 'reconciliation-balance-error' : undefined
            }
            onChange={(event) => {
              setBalanceText(event.target.value);
            }}
            onBlur={() => {
              if (statementBalance !== null) {
                setBalanceText(format(statementBalance));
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
                value: figures === undefined ? '' : format(figures.difference),
                strong: true,
                ...(differenceTone === undefined ? {} : { tone: differenceTone }),
              },
            ]}
          />
          {isDraft && (
            <p
              style={{
                color: token.colorTextSecondary,
                marginBottom: 0,
                marginTop: token.marginSM,
              }}
            >
              {text.differenceHelp}
            </p>
          )}
        </aside>
      </Flex>
    </Card>
  );
}
