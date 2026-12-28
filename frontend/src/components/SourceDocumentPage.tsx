import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { PencilSimpleIcon } from '@phosphor-icons/react/dist/csr/PencilSimple';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { SealCheckIcon } from '@phosphor-icons/react/dist/csr/SealCheck';
import { PaperPlaneTiltIcon } from '@phosphor-icons/react/dist/csr/PaperPlaneTilt';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { Alert, Button, theme } from 'antd';
import { type ReactNode, useState } from 'react';

import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { useFocusOnArrival } from '../hooks/useFocusOnArrival';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useSaveOutcome } from '../hooks/useSaveOutcome';
import { useScrollToWhenShown } from '../hooks/useScrollToWhenShown';
import {
  useDeleteDocument,
  useDocumentTransition,
  useSourceDocument,
  useVoidDocument,
} from '../hooks/useSourceDocument';
import type { Currency, DocumentStatus, DocumentTrail } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import type { LineChecks } from '../lib/lineChecks';
import { documentFailure } from '../lib/queryState';
import {
  type CycleActions,
  type SourceDocumentAdapter,
  cycleActions,
  cycleText,
  documentPermission,
} from '../lib/sourceDocuments';
import { ButtonLink } from './ButtonLink';
import { ConfirmButton } from './ConfirmButton';
import { DocumentChecks } from './DocumentChecks';
import { type KeyFigures, DocumentSheet } from './DocumentSheet';
import { DocumentStatusLabel } from './DocumentStatusLabel';
import { DocumentTrailSteps } from './DocumentTrailSteps';
import { FailureMessage } from './FailureMessage';
import { Forbidden } from './Forbidden';
import { JournalEntryList } from './JournalEntryList';
import { LoadFailed, type LoadFailure } from './LoadFailed';
import { type MoreAction, MoreActions } from './MoreActions';
import { PostingRecap, type RecapRow } from './PostingRecap';
import { RequirePermission } from './RequirePermission';
import { refusalAlert } from './RefusalAlert';
import { SuccessMessage } from './SuccessMessage';
import { TransitionErrors } from './TransitionErrors';
import { Loading, Unavailable } from './Unavailable';
import { type VoidBlock, VoidBlockedDialog } from './VoidBlockedDialog';
import { VoidDialog } from './VoidDialog';

/** What every Source Document carries apart from its own fields (ADR 0015). */
export interface CycleDocument {
  id: string;
  status: DocumentStatus;
  draft_code: string;
  number?: string;
  currency: Currency;
  version: number;
  trail: DocumentTrail;
}

/** A document's own actions beside the cycle's. */
export interface DocumentActions {
  /** Under Aksi lain, before the cycle's Void. */
  more: readonly MoreAction[];
  /** Buttons of its own beside the cycle's, e.g. Cetak. */
  buttons?: ReactNode;
  /** The dialogs its actions open, which stay outside the frame and its colours. */
  dialogs?: ReactNode;
  /** Set while the document cannot be voided: choosing Void then says why instead of asking. */
  voidBlock?: VoidBlock | undefined;
}

/** The party a document is with, and what it calls them. */
export interface Party<Document> {
  label: string;
  of: (current: Document) => string | undefined;
}

/** What one kind of Source Document puts on the arranged detail page (DocumentSheet). */
export interface Arrangement<Document> {
  /**
   * Who the document is with, under its number and in the question before its Posting; left out
   * when it is not with one party.
   */
  party?: Party<Document>;
  /** The date it is booked on. */
  date: (current: Document) => string;
  /** The lines to look at before its Posting, for the columns its lines have (DocumentChecks). */
  lineChecks?: (current: Document) => LineChecks;
  /** Beside its status, e.g. its Settlement. */
  standing?: (current: Document) => ReactNode;
  figures: (current: Document) => KeyFigures;
  /**
   * What the question before its Posting reads back as its Total; the `lead` figure where this is
   * left out.
   */
  totals?: (current: Document) => RecapRow[];
  /** Its header data, lines, and totals. */
  sheet: (current: Document) => ReactNode;
  /** The documents it relates to, beside the sheet. */
  related?: (current: Document) => ReactNode;
  /** Under the Document Trail, e.g. an estimate the document carries. */
  afterTrail?: (current: Document) => ReactNode;
  /** A hook, called by the page of the loaded document. */
  useActions?: (current: Document) => DocumentActions;
}

const useNoActions = (): DocumentActions => ({ more: [] });

interface SourceDocumentPageProps<Document extends CycleDocument> {
  document: SourceDocumentAdapter<Document>;
  id: string;
  arrangement: Arrangement<Document>;
}

/**
 * The detail page of a Source Document, arranged as DocumentSheet: its head and sheet, Document
 * Trail, Journal Entry and Jurnal Pembalik, and the cycle actions its status and the User's
 * Permissions allow.
 */
export function SourceDocumentPage<Document extends CycleDocument>(
  props: SourceDocumentPageProps<Document>,
) {
  return (
    <RequirePermission permission={documentPermission(props.document, 'read')}>
      <SourceDocumentContent {...props} />
    </RequirePermission>
  );
}

function SourceDocumentContent<Document extends CycleDocument>(
  props: SourceDocumentPageProps<Document>,
) {
  const { document, id } = props;
  const text = cycleText(document);
  const query = useSourceDocument(document, id);
  const me = useMe();
  const error = useLoadFailure(query);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const failure = error === null ? undefined : documentFailure(error, query, text);
  if (query.data === undefined && failure !== undefined) {
    return (
      <Unavailable
        title={document.label}
        {...failure}
        back={{ to: document.routes.list.to }}
        backLabel={text.backToList}
      />
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return <Loading title={document.label} />;
  }
  return (
    <DocumentDetail
      // Another document starts afresh: what the last action on this one said stays behind.
      key={query.data.id}
      {...props}
      current={query.data}
      actions={cycleActions(document, query.data.status, me.data)}
      usesCostCenters={me.data.uses_cost_centers}
      reloadFailure={failure}
    />
  );
}

type DocumentDetailProps<Document extends CycleDocument> = SourceDocumentPageProps<Document> & {
  current: Document;
  actions: CycleActions;
  usesCostCenters: boolean;
  /** Why the document on screen could not be loaded again, if it could not. */
  reloadFailure: LoadFailure | undefined;
};

function DocumentDetail<Document extends CycleDocument>(props: DocumentDetailProps<Document>) {
  const { document, current, actions, reloadFailure, arrangement } = props;
  const useActions = arrangement.useActions ?? useNoActions;
  const { more, buttons, dialogs, voidBlock } = useActions(current);
  const { journal_entry: entry, reversal_journal_entry: reversal } = current.trail;
  const { token } = theme.useToken();
  const text = cycleText(document);
  const navigate = useNavigate();
  const router = useRouter();
  const submit = useDocumentTransition(document, 'submit');
  const returnToDraft = useDocumentTransition(document, 'return-to-draft');
  const post = useDocumentTransition(document, 'post');
  const voidDocument = useVoidDocument(document);
  const remove = useDeleteDocument(document);
  const [voiding, setVoiding] = useState(false);
  const { sentFrom, mayFocus } = useActionFocus();
  const arrival = useSaveOutcome();
  const titleRef = useFocusOnArrival<HTMLHeadingElement>();
  const version = { id: current.id, version: current.version };
  const minorUnit = current.currency.minor_unit;
  const code = current.number ?? current.draft_code;
  usePageSubject(text.detailTitle(code));

  // What each status change says once it is through, and why it was refused or failed.
  const transitions = [
    {
      mutation: submit,
      done: text.submitted,
      rejected: text.submitRejected,
      failed: text.submitFailed,
    },
    {
      mutation: post,
      // The answer to the Posting has the number before the page is drawn with the posted document.
      done: text.posted(post.data?.number ?? code),
      rejected: text.postRejected,
      failed: text.postFailed,
    },
    {
      mutation: returnToDraft,
      done: text.returned,
      rejected: text.returnRejected,
      failed: text.returnFailed,
    },
  ];
  const outcomes = [...transitions, { mutation: voidDocument, done: text.voided }];
  // The dialog of a Void is still open when its request succeeds, and holds the focus until then.
  const saveDone = { saved: text.draftSaved, submitted: text.submitted };
  const done = voiding
    ? undefined
    : (outcomes.find(({ mutation }) => mutation.isSuccess)?.done ??
      (arrival.outcome === undefined ? undefined : saveDone[arrival.outcome]));

  // Starting a cycle action clears what the last one ended with, the save that led here too, so a
  // success message and a failure never show together.
  const start = (button?: HTMLElement | null) => {
    sentFrom(button);
    arrival.forget();
    for (const action of [...outcomes.map(({ mutation }) => mutation), remove]) {
      action.reset();
    }
  };

  const onPost = async (button: HTMLElement | null) => {
    start(button);
    await post.mutateAsync(version);
  };

  const onDelete = async (button: HTMLElement | null) => {
    start(button);
    const { pathname } = router.state.location;
    await remove.mutateAsync(version);
    // A User who has left the document while it was deleted stays where they chose. The address
    // is compared, not the page: one who has left and come back is on a document that is gone.
    if (router.state.location.pathname !== pathname) {
      return;
    }
    // Not awaited: the confirmation gives the focus back to the button first, and the page
    // then keeps it as the document leaves.
    void navigate({ ...document.routes.list, state: { notice: text.deleted(current.draft_code) } });
  };

  const startVoid = () => {
    start();
    setVoiding(true);
  };
  const party = arrangement.party?.of(current);
  const date = arrangement.date(current);
  // Before Posting the figure the page is read for is the document's Total.
  const lead = arrangement.figures(current).find((figure) => figure?.lead === true);
  const totals = arrangement.totals?.(current) ?? (lead === undefined ? [] : [lead]);
  const recap = [
    ...(arrangement.party === undefined || party === undefined
      ? []
      : [{ label: arrangement.party.label, value: party }]),
    { label: text.recapDateLabel, value: formatDate(date) },
    ...totals,
  ];

  const submitButton = actions.submittable && (
    <Button
      type="primary"
      icon={<PaperPlaneTiltIcon aria-hidden />}
      loading={submit.isPending}
      onClick={() => {
        start();
        submit.mutate(version);
      }}
    >
      {text.submit}
    </Button>
  );
  const postButton = actions.postable && (
    // Posting can only be undone by a Void, and its button takes the place of Ajukan, so a
    // second click on the same spot must not send it.
    <ConfirmButton
      title={text.postConfirm(current.draft_code)}
      description={<PostingRecap rows={recap} help={text.postHelp} />}
      confirmLabel={text.confirmPost}
      cancelLabel={text.cancel}
      onConfirm={onPost}
      icon={<SealCheckIcon aria-hidden />}
      type="primary"
    >
      {text.post}
    </ConfirmButton>
  );
  const returnButton = actions.returnable && (
    <Button
      icon={<ArrowUUpLeftIcon aria-hidden />}
      loading={returnToDraft.isPending}
      onClick={() => {
        start();
        returnToDraft.mutate(version);
      }}
    >
      {text.returnToDraft}
    </Button>
  );
  const editButtons = actions.editable && (
    <>
      <ButtonLink {...document.routes.edit(current.id)} icon={<PencilSimpleIcon aria-hidden />}>
        {text.edit}
      </ButtonLink>
      <ConfirmButton
        title={text.deleteConfirm(current.draft_code)}
        description={text.deleteHelp}
        confirmLabel={text.confirmDelete}
        cancelLabel={text.cancel}
        onConfirm={onDelete}
        icon={<TrashIcon aria-hidden />}
        danger
      >
        {text.delete}
      </ConfirmButton>
    </>
  );

  // The head of an arranged page stays on screen however far down the page is, so the page scrolls
  // to why an action failed.
  const refusal =
    remove.error ?? transitions.find(({ mutation }) => mutation.error !== null)?.mutation.error;

  const notices = (
    <Notices failure={refusal ?? undefined}>
      {reloadFailure !== undefined && (
        <LoadFailed {...reloadFailure} style={{ marginBottom: token.marginMD }} />
      )}
      {done !== undefined && <SuccessMessage message={done} />}
      <FailureMessage failure={refusal ?? undefined} mayFocus={mayFocus}>
        {remove.error !== null &&
          (refusalAlert(remove.error, text.conflict, { marginBottom: token.marginMD }) ?? (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: token.marginMD }}
              title={text.deleteFailed}
            />
          ))}
        {transitions.map(({ mutation, rejected, failed }) => (
          <TransitionErrors
            key={rejected}
            error={mutation.error}
            rejectedMessage={rejected}
            failedMessage={failed}
            conflictMessage={text.conflict}
            lineError={text.lineError}
          />
        ))}
      </FailureMessage>
    </Notices>
  );
  const closeVoid = () => {
    setVoiding(false);
  };
  const voidDialog =
    voiding &&
    (voidBlock === undefined ? (
      <VoidDialog
        title={text.voidTitle(code)}
        help={text.voidHelp}
        confirmLabel={text.confirmVoid}
        conflictMessage={text.conflict}
        failedMessage={text.voidFailed}
        onVoid={(values) => voidDocument.mutateAsync({ ...version, ...values })}
        pending={voidDocument.isPending}
        error={voidDocument.error}
        onClose={closeVoid}
      />
    ) : (
      <VoidBlockedDialog {...voidBlock} closeLabel={text.cancel} onClose={closeVoid} />
    ));

  const voidAction: MoreAction | undefined = actions.voidable
    ? { key: 'void', label: text.void, danger: true, onSelect: startVoid }
    : undefined;

  return (
    <>
      <DocumentSheet
        title={text.detailTitle(code)}
        titleRef={titleRef}
        standing={
          <>
            <DocumentStatusLabel status={current.status} />
            {arrangement.standing?.(current)}
          </>
        }
        party={party}
        figures={arrangement.figures(current)}
        actions={
          <>
            <MoreActions
              label={text.moreActions}
              actions={voidAction === undefined ? more : [...more, voidAction]}
            />
            {editButtons}
            {returnButton}
            {buttons}
            {submitButton}
            {postButton}
          </>
        }
        notices={
          <>
            {notices}
            {current.status === 'SUBMITTED' && (
              <DocumentChecks
                date={date}
                lines={arrangement.lineChecks?.(current) ?? {}}
                usesCostCenters={props.usesCostCenters}
              />
            )}
          </>
        }
        aside={
          <>
            {arrangement.related?.(current)}
            <DocumentTrailSteps text={text} trail={current.trail} />
            {arrangement.afterTrail?.(current)}
            {entry !== undefined && (
              <JournalEntryList
                title={text.journalEntryTitle}
                help={text.journalEntryHelp}
                entry={entry}
                minorUnit={minorUnit}
              />
            )}
            {reversal !== undefined && (
              <JournalEntryList
                title={text.reversalTitle}
                help={text.reversalHelp(formatDate(reversal.entry_date))}
                entry={reversal}
                minorUnit={minorUnit}
              />
            )}
          </>
        }
      >
        {arrangement.sheet(current)}
      </DocumentSheet>
      {dialogs}
      {voidDialog}
    </>
  );
}

/** What became of an action, above the document. A new `failure` is scrolled into view. */
function Notices({ failure, children }: { failure: Error | undefined; children: React.ReactNode }) {
  const ref = useScrollToWhenShown<HTMLDivElement>(failure);
  return <div ref={ref}>{children}</div>;
}
