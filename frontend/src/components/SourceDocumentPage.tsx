import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { Alert, Button, theme, Typography } from 'antd';
import { type ReactNode, useId, useState } from 'react';

import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { useFocusOnArrival } from '../hooks/useFocusOnArrival';
import { answered, useHasArrived } from '../hooks/useHasArrived';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useRememberOpened } from '../hooks/useRememberOpened';
import { useQueueNotice, useSaveOutcome } from '../hooks/useSaveOutcome';
import { useScrollToWhenShown } from '../hooks/useScrollToWhenShown';
import {
  useDeleteDocument,
  queueQuery,
  useDocumentTransition,
  useJournalPreview,
  useReturnDocument,
  useSourceDocument,
  useWaitingQueue,
  useVoidDocument,
} from '../hooks/useSourceDocument';
import type {
  ApprovalState,
  Currency,
  DocumentStatus,
  DocumentTrail,
  FieldError,
  JournalEntry,
} from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  byQueueOrder,
  type DocumentVersion,
  type WaitingQueue,
} from '../lib/api/sourceDocumentApi';
import { formatDate } from '../lib/dates';
import type { TrailEvent } from '../lib/trail';
import { messages } from '../lib/messages';
import type { LineChecks } from '../lib/lineChecks';
import type { ReturnValues } from '../lib/returnForm';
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
import { DocumentChecks, documentNotes, type DocumentReview, noReview } from './DocumentChecks';
import { type DocumentFacts, DocumentSheet, type DocumentAbout } from './DocumentSheet';
import { DocumentStatusLabel, IncompleteLabel } from './DocumentStatusLabel';
import { DocumentTrailSteps } from './DocumentTrailSteps';
import { FailureMessage } from './FailureMessage';
import { Forbidden } from './Forbidden';
import { JournalEntryCard } from './JournalEntryCard';
import { JournalPreviewCard } from './JournalPreviewCard';
import { LoadFailed, type LoadFailure } from './LoadFailed';
import { type MoreAction, MoreActions } from './MoreActions';
import { PostingRecap, type RecapRow } from './PostingRecap';
import { QueueNav } from './QueueNav';
import { RequirePermission } from './RequirePermission';
import { ReturnDialog } from './ReturnDialog';
import { ReturnedBanner } from './ReturnedBanner';
import { refusalAlert } from './RefusalAlert';
import { SideGroup, SideSection } from './SideSection';
import { SuccessMessage } from './SuccessMessage';
import { TransitionErrors } from './TransitionErrors';
import { Loading, Unavailable } from './Unavailable';
import { type VoidBlock, VoidBlockedDialog } from './VoidBlockedDialog';
import { VoidDialog } from './VoidDialog';

/** What every Source Document carries apart from its own fields (ADR 0015). */
export interface CycleDocument {
  id: string;
  status: DocumentStatus;
  /** Of a Diajukan one whose kind needs an Approval. */
  approval_state?: ApprovalState;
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
  /**
   * How an action of its own ended, said like a step of the cycle and forgotten when the next one
   * starts. `done` is left out while its dialog is open and holds the focus.
   */
  outcome?: {
    mutation: { isSuccess: boolean; reset: () => void };
    done: string | undefined;
  };
  /** Set while the document cannot be voided: choosing Void then says why instead of asking. */
  voidBlock?: VoidBlock | undefined;
}

/** The party a document is with, and what it calls them. */
export interface Party<Document> {
  label: string;
  of: (current: Document) => string | undefined;
  /** What the document is about, under the party's name. */
  about?: (current: Document) => readonly DocumentAbout[];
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
  /** Its Entri Jurnal says its lines again, so that card stands folded. */
  entryRepeatsSheet?: boolean;
  /** A hook, called by the page of the loaded document: what else Perlu diperiksa says of it. */
  useReview?: (current: Document) => DocumentReview;
  /** Beside its status, e.g. its Settlement. */
  standing?: (current: Document) => ReactNode;
  /** A Draf saved before it is complete: marked so, and Ajukan is not yet the step to take. */
  incomplete?: (current: Document) => boolean;
  /** The strip of facts under its number, beside its party. */
  facts: (current: Document) => DocumentFacts;
  /**
   * What the question before its Posting reads back as its Total; the `lead` fact where this is
   * left out.
   */
  totals?: (current: Document) => RecapRow[];
  /** Its lines and totals, with the facts the strip leaves out. */
  sheet: (current: Document) => ReactNode;
  /** Under the reasons the journal preview gives for why Posting would be refused. */
  refusalNote?: (current: Document, refused: readonly FieldError[]) => string | undefined;
  /** Above the sheet: what a Draf is warned about. */
  warnings?: (current: Document) => ReactNode;
  /** The card of what settled it, beside the sheet. */
  settlement?: (current: Document) => ReactNode;
  /** The steps of its Jejak Dokumen that the other kinds do not have. */
  trailMore?: (current: Document) => readonly TrailEvent[];
  /** The rows of Dokumen terkait, beside the sheet. */
  related?: (current: Document) => ReactNode;
  /** What a void of it leaves the User to do elsewhere. */
  voidWarning?: (current: Document) => string | undefined;
  /** A hook, called by the page of the loaded document. */
  useActions?: (current: Document) => DocumentActions;
}

const useNoActions = (): DocumentActions => ({ more: [] });
const useNoReview = () => noReview;

interface SourceDocumentPageProps<Document extends CycleDocument> {
  document: SourceDocumentAdapter<Document>;
  id: string;
  arrangement: Arrangement<Document>;
}

/**
 * The detail page of a Source Document, arranged as DocumentSheet: its head and facts, its sheet
 * with the Journal Entry and Jurnal Pembalik under it, the column beside it, and the cycle actions
 * its status and the User's Permissions allow.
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
      actions={cycleActions(document, query.data, me.data)}
      usesCostCenters={me.data.uses_cost_centers}
      userId={me.data.id}
      reloadFailure={failure}
    />
  );
}

const queueText = messages.documentQueue;

/** A step of the cycle that has a queue, and what it says on the way to the next one. */
interface QueueStep {
  /** Sends it, answering the document as it now is. */
  take: () => Promise<CycleDocument>;
  queue: WaitingQueue;
  done: (number: string) => string;
  opening: (number: string, next: string) => string;
}

type DocumentDetailProps<Document extends CycleDocument> = SourceDocumentPageProps<Document> & {
  current: Document;
  actions: CycleActions;
  usesCostCenters: boolean;
  /** Who is looking at it, to tell one's own submission. */
  userId: string;
  /** Why the document on screen could not be loaded again, if it could not. */
  reloadFailure: LoadFailure | undefined;
};

function DocumentDetail<Document extends CycleDocument>(props: DocumentDetailProps<Document>) {
  const { document, current, actions, reloadFailure, arrangement } = props;
  const useActions = arrangement.useActions ?? useNoActions;
  const { more, buttons, dialogs, outcome, voidBlock } = useActions(current);
  const useReview = arrangement.useReview ?? useNoReview;
  usePageHelp(current.status === 'SUBMITTED' ? messages.help.review : messages.help.detail);
  const review = useReview(current);
  const { journal_entry: entry, reversal_journal_entry: reversal } = current.trail;
  const { token } = theme.useToken();
  const text = cycleText(document);
  const navigate = useNavigate();
  const router = useRouter();
  const submit = useDocumentTransition(document, 'submit');
  const returnToDraft = useReturnDocument(document);
  const approve = useDocumentTransition(document, 'approve');
  const post = useDocumentTransition(document, 'post');
  const voidDocument = useVoidDocument(document);
  const remove = useDeleteDocument(document);
  const [voiding, setVoiding] = useState(false);
  // The return dialog, holding who had submitted the document when it opened: the reload after a
  // conflict takes that off, and the dialog must not change what it says under the User.
  const [returning, setReturning] = useState<{
    submitter: CycleDocument['trail']['submitted_by'];
  }>();
  const { sentFrom, mayFocus } = useActionFocus();
  const arrival = useSaveOutcome();
  const postedBefore = useQueueNotice();
  const queryClient = useQueryClient();
  const noticeId = useId();
  // The User checks it before the step they can take, so it waits in that step's queue.
  const queue = useWaitingQueue(document, actions.queue);
  // Between a step and where it leads, its own message waits; holds the queue it was taken in.
  const [movingFrom, setMovingFrom] = useState<WaitingQueue>();
  const movingOn = movingFrom !== undefined;
  const [finished, setFinished] = useState<string>();
  const titleRef = useFocusOnArrival<HTMLHeadingElement>();
  const version = { id: current.id, version: current.version };
  const minorUnit = current.currency.minor_unit;
  const code = current.number ?? current.draft_code;
  usePageSubject(text.detailTitle(code));
  useRememberOpened(current.id, code);

  // What each status change says once it is through, and why it was refused or failed.
  const transitions = [
    {
      mutation: submit,
      done: text.submitted,
      rejected: text.submitRejected,
      failed: text.submitFailed,
    },
    {
      mutation: approve,
      done: text.approved,
      rejected: text.approveRejected,
      failed: text.approveFailed,
    },
    {
      mutation: post,
      // The answer to the Posting has the number before the page is drawn with the posted document.
      done: text.posted(post.data?.number ?? code),
      rejected: text.postRejected,
      failed: text.postFailed,
    },
  ];
  // The dialogs of a return and a Void tell their own failures.
  const outcomes = [
    ...(outcome === undefined ? [] : [outcome]),
    ...transitions,
    { mutation: returnToDraft, done: text.returned },
    { mutation: voidDocument, done: text.voided },
  ];
  // A dialog is still open when its request succeeds, and holds the focus until then.
  const saveDone = { saved: text.draftSaved, submitted: text.submitted };
  const done =
    voiding || returning !== undefined || movingOn
      ? undefined
      : ((outcome?.mutation.isSuccess === true ? outcome.done : undefined) ??
        finished ??
        outcomes.find(({ mutation }) => mutation.isSuccess)?.done ??
        (arrival.outcome === undefined ? undefined : saveDone[arrival.outcome]));

  // Starting a cycle action clears what the last one ended with, the save that led here too, so a
  // success message and a failure never show together.
  const start = (button?: HTMLElement | null) => {
    sentFrom(button);
    arrival.forget();
    postedBefore.forget();
    setFinished(undefined);
    for (const action of [...outcomes.map(({ mutation }) => mutation), remove]) {
      action.reset();
    }
  };

  const date = arrangement.date(current);
  // Takes the step and opens the next one waiting for it, or says the queue is done. A User who
  // has left the page meanwhile stays where they chose.
  const takeStep = async (button: HTMLElement | null, step: QueueStep) => {
    start(button);
    const { pathname } = router.state.location;
    setMovingFrom(step.queue);
    try {
      const taken = await step.take();
      const waiting = await queryClient
        .query({ ...queueQuery(document, step.queue), staleTime: 0 })
        .catch(() => undefined);
      if (waiting === undefined || router.state.location.pathname !== pathname) {
        return;
      }
      const mine = { id: current.id, draft_code: current.draft_code, date };
      const others = waiting.filter((other) => other.id !== current.id);
      // The one after it in the queue's order, else the first still waiting.
      const next = others.find((other) => byQueueOrder(other, mine) > 0) ?? others[0];
      const number = taken.number ?? code;
      if (next === undefined) {
        setFinished(step.done(number));
        return;
      }
      void navigate({
        ...document.routes.detail(next.id),
        state: {
          queueNotice: { message: step.opening(number, next.draft_code), fromId: current.id },
        },
      });
    } finally {
      setMovingFrom(undefined);
    }
  };
  const onApprove = (button: HTMLElement | null) =>
    takeStep(button, {
      take: () => approve.mutateAsync(version),
      queue: 'AWAITING_APPROVAL',
      done: () => queueText.approvedDone(current.draft_code),
      opening: (_, next) => queueText.approvedOpening(current.draft_code, next),
    });
  const onPost = (button: HTMLElement | null) =>
    takeStep(button, {
      take: () => post.mutateAsync(version),
      queue: 'SUBMITTED',
      done: (number) => queueText.done(current.draft_code, number),
      opening: (number, next) => queueText.opening(current.draft_code, number, next),
    });

  // Sending one back is as much a decision on the queue as approving it, so whoever may approve it
  // goes on to the next one the same way. Anyone else stays on the document.
  const onReturn = ({ reason }: ReturnValues) => {
    const change = { ...version, reason };
    if (!actions.approvable) {
      return returnToDraft.mutateAsync(change);
    }
    return takeStep(null, {
      take: () => returnToDraft.mutateAsync(change),
      queue: 'AWAITING_APPROVAL',
      done: () => queueText.returnedDone(current.draft_code),
      opening: (_, next) => queueText.returnedOpening(current.draft_code, next),
    });
  };

  // A change refused because another got there first: the page has mostly loaded what they saved
  // by now, and says so rather than asking to open it again.
  const conflictOf = (sent: DocumentVersion | undefined) =>
    sent !== undefined && current.version > sent.version ? text.conflictReloaded : text.conflict;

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

  const startReturn = () => {
    start();
    setReturning({ submitter: current.trail.submitted_by });
  };
  const startVoid = () => {
    start();
    setVoiding(true);
  };
  const party = arrangement.party?.of(current);
  const facts = arrangement.facts(current);
  // Before Posting the fact the page is read for is the document's Total.
  const lead = facts.find((fact) => fact?.lead === true);
  const totals = arrangement.totals?.(current) ?? (lead === undefined ? [] : [lead]);
  const recap = [
    ...(arrangement.party === undefined || party === undefined
      ? []
      : [{ label: arrangement.party.label, value: party }]),
    { label: text.recapDateLabel, value: formatDate(date) },
    ...totals,
  ];
  // The question covers the card that lists them, so it says how many there are to go back to.
  // Whoever decides about it, by approving or posting, is told what there is to look at.
  const notes =
    actions.postable || actions.approvable
      ? documentNotes({
          date,
          lines: arrangement.lineChecks?.(current) ?? {},
          usesCostCenters: props.usesCostCenters,
          review,
        }).length
      : 0;

  const incomplete = arrangement.incomplete?.(current) === true;
  const submitButton = actions.submittable && (
    <Button
      type={incomplete ? 'default' : 'primary'}
      loading={submit.isPending}
      onClick={() => {
        start();
        submit.mutate(version);
      }}
    >
      {text.submit}
    </Button>
  );
  const stillToCheck = notes === 0 ? undefined : messages.documentChecks.stillToCheck(notes);
  const approveButton = actions.approvable && (
    <ConfirmButton
      title={text.approveConfirm(current.draft_code)}
      description={<PostingRecap rows={recap} warning={stillToCheck} help={text.approveHelp} />}
      confirmLabel={text.confirmApprove}
      cancelLabel={text.cancel}
      onConfirm={onApprove}
      type="primary"
    >
      {text.approve}
    </ConfirmButton>
  );
  // Said where the button of the next step would stand.
  const stepNote = (note: string) => (
    <Typography.Text type="secondary" style={{ alignSelf: 'center' }}>
      {note}
    </Typography.Text>
  );
  // One sentence where the submitter may neither approve nor post it.
  const ownBoth = actions.awaitsApproval === 'own' && actions.ownPostingForbidden;
  const approvalNote =
    actions.awaitsApproval !== undefined &&
    !ownBoth &&
    stepNote(actions.awaitsApproval === 'own' ? text.ownApprovalNote : text.waitingApprovalNote);
  const ownPostingNote =
    actions.ownPostingForbidden &&
    stepNote(ownBoth ? text.ownApprovalAndPostingNote : text.ownPostingNote);
  const postButton = actions.postable && (
    // Posting can only be undone by a Void, and its button takes the place of Ajukan, so a
    // second click on the same spot must not send it.
    <ConfirmButton
      title={text.postConfirm(current.draft_code)}
      description={<PostingRecap rows={recap} warning={stillToCheck} help={text.postHelp} />}
      confirmLabel={text.confirmPost}
      cancelLabel={text.cancel}
      onConfirm={onPost}
      type="primary"
    >
      {text.post}
    </ConfirmButton>
  );
  const returnButton = actions.returnable && (
    <Button onClick={startReturn}>{text.returnToDraft}</Button>
  );
  const editButtons = actions.editable && (
    <>
      <ButtonLink {...document.routes.edit(current.id)}>{text.edit}</ButtonLink>
      <ConfirmButton
        title={text.deleteConfirm(current.draft_code)}
        description={text.deleteHelp}
        confirmLabel={text.confirmDelete}
        cancelLabel={text.cancel}
        onConfirm={onDelete}
        danger
      >
        {text.delete}
      </ConfirmButton>
    </>
  );

  // An action of the document's own does not call `start`, so what a step before it was refused
  // for goes once the action is through: a success message and a failure never show together.
  const ownDone = outcome?.mutation.isSuccess === true;
  // The head of an arranged page stays on screen however far down the page is, so the page scrolls
  // to why an action failed.
  const refusal = ownDone
    ? undefined
    : (remove.error ?? transitions.find(({ mutation }) => mutation.error !== null)?.mutation.error);

  const notices = (
    <Notices failure={refusal ?? undefined}>
      {reloadFailure !== undefined && (
        <LoadFailed {...reloadFailure} style={{ marginBottom: token.marginMD }} />
      )}
      {done !== undefined && (
        <SuccessMessage
          message={done}
          action={
            done === finished && (
              <ButtonLink {...document.routes.list}>{queueText.toList}</ButtonLink>
            )
          }
        />
      )}
      {done === undefined && postedBefore.notice !== undefined && (
        // Read with the title, which has the focus, rather than announced apart from it.
        <Alert
          id={noticeId}
          type="success"
          showIcon
          role="none"
          style={{ marginBottom: token.marginMD }}
          title={postedBefore.notice.message}
          action={
            <ButtonLink {...document.routes.detail(postedBefore.notice.fromId)}>
              {queueText.see(document.noun)}
            </ButtonLink>
          }
        />
      )}
      <FailureMessage failure={refusal ?? undefined} mayFocus={mayFocus}>
        {!ownDone &&
          remove.error !== null &&
          (refusalAlert(remove.error, conflictOf(remove.variables), {
            marginBottom: token.marginMD,
          }) ?? (
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: token.marginMD }}
              title={text.deleteFailed}
            />
          ))}
        {(ownDone ? [] : transitions).map(({ mutation, rejected, failed }) => (
          <TransitionErrors
            key={rejected}
            error={mutation.error}
            rejectedMessage={rejected}
            failedMessage={failed}
            conflictMessage={conflictOf(mutation.variables)}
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
        conflictMessage={conflictOf(voidDocument.variables)}
        failedMessage={text.voidFailed}
        summary={recap}
        warning={arrangement.voidWarning?.(current)}
        {...(entry !== undefined && {
          reversal: { title: text.reversalPreviewTitle, entry, minorUnit },
        })}
        onVoid={(values) => voidDocument.mutateAsync({ ...version, ...values })}
        pending={voidDocument.isPending}
        error={voidDocument.error}
        onClose={closeVoid}
      />
    ) : (
      <VoidBlockedDialog {...voidBlock} closeLabel={text.close} onClose={closeVoid} />
    ));

  // One's own submission may be withdrawn without a reason; the server holds others to one.
  const submitter = returning?.submitter;
  const withdrawing = submitter?.id === props.userId;
  const returnDialog = returning !== undefined && (
    <ReturnDialog
      title={text.returnTitle(current.draft_code)}
      help={
        withdrawing || submitter === undefined
          ? text.returnOwnHelp
          : // Beranda lists it under the User who made it.
            current.trail.created_by.id === submitter.id
            ? text.returnHelpOnHome(submitter.name)
            : text.returnHelp(submitter.name)
      }
      note={text.returnReasonNote}
      required={!withdrawing}
      confirmLabel={text.returnToDraft}
      cancelLabel={text.cancel}
      conflictMessage={conflictOf(returnToDraft.variables)}
      failedMessage={text.returnFailed}
      onReturn={onReturn}
      // Stays busy while the next one waiting is being found.
      pending={returnToDraft.isPending || movingOn}
      error={returnToDraft.error}
      onClose={() => {
        setReturning(undefined);
      }}
    />
  );

  const voidAction: MoreAction | undefined = actions.voidable
    ? { key: 'void', label: text.void, danger: true, onSelect: startVoid }
    : undefined;

  const checked = current.status === 'SUBMITTED';
  // The journal preview and Perlu diperiksa change how much stands above and beside the lines, so
  // a document to check is shown under its head once both are answered, once for each (#750).
  const preview = useJournalPreview(document, version, { enabled: checked });
  const arrived = useHasArrived(!checked || (answered(preview) && review.pending === undefined));
  const at = checked ? (queue.data?.findIndex(({ id }) => id === current.id) ?? -1) : -1;
  const openWaiting = (index: number) => {
    const other = queue.data?.[index];
    return other === undefined
      ? undefined
      : () => {
          void navigate(document.routes.detail(other.id));
        };
  };
  const journal = (title: string, help: string | undefined, of: JournalEntry, folded = false) => (
    <JournalEntryCard
      folded={folded}
      title={title}
      {...(help !== undefined && { help })}
      ledgerText={text.ledgerLink}
      totalText={text.journalTotalLabel}
      entry={of}
      minorUnit={minorUnit}
    />
  );
  return (
    <>
      <DocumentSheet
        title={code}
        kind={document.label}
        titleRef={titleRef}
        titleDescribedBy={postedBefore.notice === undefined ? undefined : noticeId}
        standing={
          <>
            <DocumentStatusLabel
              status={current.status}
              approval={current.approval_state}
              returned={current.trail.returned_by !== undefined}
            />
            {incomplete && <IncompleteLabel />}
            {arrangement.standing?.(current)}
          </>
        }
        party={
          arrangement.party === undefined || party === undefined
            ? undefined
            : {
                label: arrangement.party.label,
                name: party,
                about: arrangement.party.about?.(current) ?? [],
              }
        }
        facts={facts}
        // Nothing is started on the document just moved while the next one is being found.
        actions={
          movingOn && actions.queue !== movingFrom ? undefined : (
            <>
              {actions.queue !== undefined && queue.data !== undefined && at >= 0 && (
                <QueueNav
                  label={actions.queue === 'SUBMITTED' ? queueText.label : queueText.approvalLabel}
                  at={at + 1}
                  of={queue.data.length}
                  onPrevious={openWaiting(at - 1)}
                  onNext={openWaiting(at + 1)}
                />
              )}
              <MoreActions
                label={text.moreActions}
                actions={voidAction === undefined ? more : [...more, voidAction]}
              />
              {editButtons}
              {returnButton}
              {buttons}
              {submitButton}
              {approveButton}
              {postButton}
              {approvalNote}
              {ownPostingNote}
            </>
          )
        }
        notices={
          <>
            {notices}
            {current.status === 'DRAFT' && (
              <ReturnedBanner trail={current.trail} style={{ marginBottom: token.marginMD }} />
            )}
            {arrangement.warnings?.(current)}
          </>
        }
        asideLeads={checked}
        held={!arrived}
        above={
          checked && (
            <JournalPreviewCard
              document={document}
              current={version}
              date={date}
              minorUnit={minorUnit}
              postable={actions.postable}
              note={(refused) => arrangement.refusalNote?.(current, refused)}
            />
          )
        }
        aside={
          <>
            {checked && (
              <>
                <DocumentChecks
                  date={date}
                  lines={arrangement.lineChecks?.(current) ?? {}}
                  usesCostCenters={props.usesCostCenters}
                  review={review}
                />
                <SideSection title={text.afterPostingTitle}>{text.afterPostingHelp}</SideSection>
              </>
            )}
            {arrangement.settlement?.(current)}
            {arrangement.related !== undefined && (
              <SideGroup title={text.relatedTitle}>{arrangement.related(current)}</SideGroup>
            )}
            <DocumentTrailSteps
              text={text}
              trail={current.trail}
              more={arrangement.trailMore?.(current)}
            />
          </>
        }
        below={
          <>
            {entry !== undefined &&
              journal(text.journalEntryTitle, undefined, entry, arrangement.entryRepeatsSheet)}
            {reversal !== undefined &&
              journal(
                text.reversalTitle,
                text.reversalHelp(formatDate(reversal.entry_date)),
                reversal,
              )}
          </>
        }
      >
        {arrangement.sheet(current)}
      </DocumentSheet>
      {dialogs}
      {returnDialog}
      {voidDialog}
    </>
  );
}

/** What became of an action, above the document. A new `failure` is scrolled into view. */
function Notices({ failure, children }: { failure: Error | undefined; children: React.ReactNode }) {
  const ref = useScrollToWhenShown<HTMLDivElement>(failure);
  return <div ref={ref}>{children}</div>;
}
