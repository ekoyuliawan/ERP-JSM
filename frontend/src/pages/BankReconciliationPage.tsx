import { getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Button,
  ConfigProvider,
  Input,
  Space,
  Table,
  type TableColumnsType,
  theme,
  Typography,
} from 'antd';
import { useState } from 'react';

import { BankReconciliationLoader } from '../components/BankReconciliationLoader';
import { BankReconciliationStatusLabel } from '../components/BankReconciliationStatusLabel';
import { QueueTabs } from '../components/ListBar';
import { LineTick, ShownTick } from '../components/ReconciliationTicks';
import { ListSearch } from '../components/ListSearch';
import { LoadFailed, type LoadFailure } from '../components/LoadFailed';
import { ListNotices } from '../components/MasterList';
import { NoData, Page } from '../components/Page';
import { PageBar } from '../components/PageBar';
import { pageTableLook, wholeClass } from '../components/pageTable';
import { PrintLink } from '../components/PrintLink';
import { RequiredMark } from '../components/RequiredMark';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { SaveErrors } from '../components/SaveErrors';
import { SheetBar } from '../components/SheetBar';
import { heldClass, ReportSheet, SheetKeys, tickedRowClass } from '../components/ReportSheet';
import { SheetFigure } from '../components/SheetFigure';
import { FigureGroup, stripFieldClass, TitleChip, WorkStrip } from '../components/SheetWorkspace';
import { SuccessMessage } from '../components/SuccessMessage';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { Loading, Unavailable } from '../components/Unavailable';
import { reconciliationLineColumns } from '../components/reconciliationLineColumns';
import { usePageHelp, useScreenShortcuts } from '../hooks/useScreenShortcuts';
import { useActionFocus } from '../hooks/useActionFocus';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useChangeBankReconciliation } from '../hooks/useBankReconciliations';
import { usePageSubject } from '../hooks/usePageSubject';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { BankReconciliation, BankReconciliationLine, Me } from '../lib/api/client';
import { VersionConflictError } from '../lib/api/errors';
import {
  figuresOf,
  isLineFound,
  type LineView,
  linesClicked,
  lineViews,
  orderedTicks,
  parseSignedAmount,
  sameTicks,
  tickedIdsOf,
} from '../lib/bankReconciliation';
import { formatDate, formatDateTime } from '../lib/dates';
import { narrowForWords } from '../lib/journalWords';
import { messages } from '../lib/messages';
import { formatAmount, subtractAmounts } from '../lib/money';
import { scrollWorkToTop } from '../lib/pageScroller';
import { can } from '../lib/permissions';
import { reconciliationShortcuts } from '../lib/shortcuts';
import { listBarTheme } from '../theme';

const text = messages.bankReconciliations;
const route = getRouteApi('/shell/cash-bank/reconciliations/$bankReconciliationId');
const searchId = 'reconciliation-line-search';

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
  usePageHelp(messages.help.reconciliation);
  const { token } = theme.useToken();
  const narrow = useMediaQuery(narrowForWords);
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
  const [word, setWord] = useState('');
  // Where a click with Shift starts from.
  const [lastClicked, setLastClicked] = useState<string>();
  useScreenShortcuts(editable ? reconciliationShortcuts.list : undefined);
  // A button that widens or clears the search leaves with the focus, which goes to the search.
  const keepFocusInSearch = useKeepFocusInPage(searchId);
  // A line ticked or unticked stays on screen until a tab is chosen again, so no row moves under
  // the User and a wrong tick is undone where it was made.
  const [view, setView] = useState<{ tab: LineView; touched: ReadonlySet<string> }>({
    tab: 'all',
    touched: new Set(),
  });
  const matched = reconciliation.lines.filter((line) => ticked.has(line.id)).length;
  const counts: Record<LineView, number> = {
    all: reconciliation.lines.length,
    unmatched: reconciliation.lines.length - matched,
    matched,
  };
  const isInTab = ({ id }: BankReconciliationLine) =>
    view.tab === 'all' || view.touched.has(id) || ticked.has(id) === (view.tab === 'matched');
  const found = reconciliation.lines.filter((line) => isLineFound(line, word));
  const shown = found.filter(isInTab);
  const sought = word.trim();
  const chooseTab = (tab: LineView) => {
    setView({ tab, touched: new Set() });
    scrollWorkToTop();
  };
  // Why no line is shown, the same on screen and to a screen reader.
  const whyNone = () => {
    if (reconciliation.lines.length === 0) {
      return text.noLines;
    }
    if (sought === '') {
      return view.tab === 'matched' ? text.noneMatched : text.allMatched;
    }
    return view.tab === 'all'
      ? messages.documentList.noMatch(sought)
      : text.noMatchInTab(sought, text.views[view.tab]);
  };
  const emptyLines = () => {
    if (reconciliation.lines.length === 0) {
      return <NoData>{whyNone()}</NoData>;
    }
    if (sought === '') {
      return <NoData filtered>{whyNone()}</NoData>;
    }
    return (
      <NoData
        quoting
        searched={{
          hint: messages.documentList.noMatchHint,
          action: (
            <Space wrap ref={keepFocusInSearch}>
              {found.length > 0 && (
                <Button
                  onClick={() => {
                    chooseTab('all');
                  }}
                >
                  {text.searchAll}
                </Button>
              )}
              <Button
                onClick={() => {
                  setWord('');
                }}
              >
                {messages.documentList.clearSearch}
              </Button>
            </Space>
          ),
        }}
      >
        {whyNone()}
      </NoData>
    );
  };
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
  const mayComplete = can(me, 'bank_reconciliation.post');
  // What is left to do with a Draf whose ticks are saved, and by whom.
  const nextStep = () => {
    if (!balanced) {
      return text.differenceHelp;
    }
    return mayComplete ? text.readyToComplete : text.savedAwaitingCompletion;
  };
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const differenceTone = figures === undefined ? undefined : balanced ? 'success' : 'wrong';
  const difference = figures === undefined ? '' : format(figures.difference);

  const shownIds = shown.map(({ id }) => id);
  const tick = (ids: readonly string[], on: boolean) => {
    // Each stays on screen until a tab is chosen again, however it was ticked.
    setView(({ tab, touched }) => ({ tab, touched: new Set([...touched, ...ids]) }));
    setEditedTicks((current) => {
      const next = new Set(current ?? ticked);
      for (const id of ids) {
        if (on) {
          next.add(id);
        } else {
          next.delete(id);
        }
      }
      return next;
    });
  };

  const columns: TableColumnsType<BankReconciliationLine> = [
    {
      title: (
        <ShownTick
          total={shown.length}
          matched={shownIds.filter((id) => ticked.has(id)).length}
          disabled={!editable || change.isPending}
          onChange={(on) => {
            tick(shownIds, on);
          }}
        />
      ),
      key: 'ticked',
      width: 80,
      render: (_, { id, source_number, amount }) => (
        <LineTick
          id={id}
          label={text.tickLine(source_number, format(amount))}
          checked={ticked.has(id)}
          disabled={!editable || change.isPending}
          onChange={(on, withShift) => {
            tick(linesClicked(shownIds, withShift ? lastClicked : undefined, id), on);
            setLastClicked(id);
          }}
        />
      ),
    },
    ...reconciliationLineColumns(format, wholeClass, false, narrow),
  ];
  // Each column is held at what its longest value in any line needs, so none moves as the tab or
  // the search changes which lines are shown. A minimum only: a longer value still widens it.
  // Every value, one a line: the widest in letters is not always the longest in characters.
  const each = (values: string[]) => [...new Set(values)].join('\n');
  const amountOn = (side: BankReconciliationLine['side']) =>
    each(
      reconciliation.lines.filter((line) => line.side === side).map((line) => format(line.amount)),
    );
  const heldValues: Record<string, string> = {
    date: each(reconciliation.lines.map((line) => formatDate(line.entry_date))),
    number: each(reconciliation.lines.map((line) => line.source_number)),
    receipt: amountOn('DEBIT'),
    payment: amountOn('CREDIT'),
  };
  const heldColumns = columns.map((column) => {
    const held = heldValues[String(column.key)];
    const { title } = column;
    return held === undefined || typeof title !== 'string'
      ? column
      : {
          ...column,
          title: (
            <span className={heldClass} data-held={held}>
              {title}
            </span>
          ),
        };
  });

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

  return (
    <Page
      fill
      title={heading}
      note={
        <TitleChip>
          <BankReconciliationStatusLabel status={reconciliation.status} />
        </TitleChip>
      }
      actions={actions}
    >
      <UnsavedChangesDialog
        changes={unsaved}
        title={messages.unsavedChanges.discardTitle(heading)}
      />
      <ListNotices>
        {reloadFailure !== undefined && (
          <LoadFailed {...reloadFailure} style={{ marginBlock: token.marginXS }} />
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
            title={text.completedBy(
              reconciliation.completed_by.name,
              formatDateTime(reconciliation.completed_at),
            )}
          />
        )}
      </ListNotices>
      <WorkStrip>
        <div className={stripFieldClass}>
          <label htmlFor="reconciliation-statement-balance">
            {text.statementBalanceLabel}
            {editable && <RequiredMark />}
          </label>
          <ConfigProvider theme={listBarTheme}>
            <Input
              id="reconciliation-statement-balance"
              inputMode="decimal"
              required={editable}
              style={{ display: 'block', width: token.controlHeight * 8, textAlign: 'end' }}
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
          </ConfigProvider>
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
        <FigureGroup title={text.summaryTitle}>
          <SheetFigure
            label={text.receiptsInTransitLabel}
            value={figures === undefined ? '' : format(figures.receiptsInTransit)}
          />
          <SheetFigure
            label={text.paymentsInTransitLabel}
            value={figures === undefined ? '' : format(figures.paymentsInTransit)}
          />
          <SheetFigure
            label={text.statementPerBooksLabel}
            value={figures === undefined ? '' : format(figures.statementPerBooks)}
          />
        </FigureGroup>
      </WorkStrip>
      {/* The search stands with the tabs: beside this title, which holds the account's name, it
          would take a line of its own from the rows. */}
      <ConfigProvider theme={listBarTheme}>
        <PageBar
          choices={[
            // The bar at the foot keeps its words off paper.
            text.matched(matched, reconciliation.lines.length),
            view.tab !== 'all' &&
              messages.documentList.filterValue(text.viewsLabel, text.views[view.tab]),
            sought !== '' && messages.documentList.filterValue(text.searchLabel, sought),
          ]}
          end={
            <ListSearch
              id={searchId}
              list={text.title}
              label={text.searchLabel}
              placeholder={text.searchPlaceholder}
              word={word}
              onSearch={(typed) => {
                setWord(typed);
                scrollWorkToTop();
              }}
            />
          }
        >
          <QueueTabs
            label={text.viewsLabel}
            value={view.tab}
            options={lineViews.map((value) => ({
              value,
              label: text.views[value],
              count: counts[value],
            }))}
            onChange={(chosen) => {
              const tab = lineViews.find((each) => each === chosen);
              if (tab !== undefined) {
                chooseTab(tab);
              }
            }}
          />
        </PageBar>
      </ConfigProvider>
      <ReportSheet
        label={text.linesTitle}
        rows={editable ? shownIds : undefined}
        foot={editable && <SheetKeys hints={reconciliationShortcuts.hints} />}
      >
        <Table<BankReconciliationLine>
          aria-label={text.linesTitle}
          rowKey="id"
          columns={heldColumns}
          dataSource={shown}
          rowClassName={({ id }) => (editable && ticked.has(id) ? tickedRowClass : '')}
          locale={{ emptyText: emptyLines() }}
          scroll={{ x: true }}
          pagination={false}
          {...pageTableLook}
        />
      </ReportSheet>
      <ResultAnnouncement
        query={{
          data: { total: shown.length },
          isError: false,
          isFetching: false,
          isPlaceholderData: false,
        }}
        total={(total) => text.found(total, text.views[view.tab], sought)}
        empty={whyNone()}
      />
      <SheetBar
        message={
          <>
            <div>{text.matched(matched, reconciliation.lines.length)}</div>
            {dirty && (
              // Said at once when it appears.
              <Typography.Text type="secondary" role="alert">
                {text.unsaved}
              </Typography.Text>
            )}
            {isDraft && (
              // Emptied while unsaved, so that a Simpan is heard: a region that arrives with
              // its words is not read out.
              <div role="status">
                {!dirty && <Typography.Text type="secondary">{nextStep()}</Typography.Text>}
              </div>
            )}
          </>
        }
        figures={
          <>
            <SheetFigure
              label={text.statementBalanceLabel}
              value={statementBalance === null ? '' : format(statementBalance)}
            />
            <SheetFigure
              label={text.bookBalanceLabel}
              value={format(reconciliation.book_balance)}
            />
            <SheetFigure label={text.differenceLabel} value={difference} tone={differenceTone} />
          </>
        }
      >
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
        {isDraft && mayComplete && (
          <Button
            // Yellow only once there is nothing left to tick.
            type={balanced ? 'primary' : 'default'}
            disabled={!balanced || change.isPending}
            loading={change.isPending && change.variables.action === 'complete'}
            onClick={complete}
          >
            {text.complete}
          </Button>
        )}
      </SheetBar>
    </Page>
  );
}
