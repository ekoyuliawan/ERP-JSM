import { PaperPlaneTiltIcon } from '@phosphor-icons/react/dist/csr/PaperPlaneTilt';
import { FloppyDiskIcon } from '@phosphor-icons/react/dist/csr/FloppyDisk';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, Card, Flex, Form, Typography, theme } from 'antd';
import {
  type ComponentType,
  type FunctionComponent,
  type ReactNode,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  type DefaultValues,
  type FieldValues,
  type Path,
  type Resolver,
  type UseFormReturn,
  get,
  useFieldArray,
  useForm,
} from 'react-hook-form';

import { useMe } from '../hooks/useAuth';
import { useFocusFirstEmpty } from '../hooks/useFocusFirstEmpty';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useSaveKeys } from '../hooks/useSaveKeys';
import { useScreenShortcuts } from '../hooks/useScreenShortcuts';
import {
  useDocumentChange,
  useDocumentFormOptions,
  useDocumentTransition,
  useSourceDocument,
} from '../hooks/useSourceDocument';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { Currency } from '../lib/api/client';
import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { today } from '../lib/dates';
import { type Ref, heldRefs, lineCopy, linesControl, rowsName } from '../lib/documentForm';
import { focusFirstError, wholeLinesError } from '../lib/errorFocus';
import { afterIsian, beforeIsian, isianOf } from '../lib/formKeys';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { documentFailure } from '../lib/queryState';
import { placeServerErrors } from '../lib/serverErrors';
import { formShortcuts, withCommand } from '../lib/shortcuts';
import {
  type Destination,
  type SourceDocumentAdapter,
  cycleText,
  documentPermission,
} from '../lib/sourceDocuments';
import { HeldRefs } from './DocumentFormFields';
import styles from './DocumentFormPage.module.css';
import { FailureMessage } from './FailureMessage';
import { Forbidden } from './Forbidden';
import { FormBar } from './FormBar';
import { KeyHints } from './KeyHints';
import { type LineColumn, LineGrid } from './LineGrid';
import { Page } from './Page';
import { requiredMark } from './RequiredMark';
import { RequirePermission } from './RequirePermission';
import { RowsTitle } from './RowsTitle';
import { SaveErrors } from './SaveErrors';
import type { CycleDocument } from './SourceDocumentPage';
import { Loading, Unavailable } from './Unavailable';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';

const text = messages.documentForm;

/** The texts of one document's form, from its own messages. */
export interface DocumentFormText {
  newTitle: string;
  editTitle: (code: string) => string;
  optionsFailed: string;
  notDraft: string;
  saveFailed: string;
}

/** What each part of a document's form is given to draw its fields with. */
export interface DocumentPartProps<Document, Options, Values extends FieldValues> {
  form: UseFormReturn<Values>;
  options: Options;
  /**
   * The Draf as opened or as this form last saved it, never a copy saved by someone else; none
   * for a new document not yet saved.
   */
  saved: Document | undefined;
  currency: Currency;
  /** Makes the inputs' ids unique on the page, e.g. "sales-invoice". */
  idPrefix: string;
  /**
   * Said by whoever fills the lines anew, such as another Pelanggan's: a line removed from the
   * old ones is then no longer offered back.
   */
  onLinesReplaced: () => void;
}

export interface DocumentLineProps<
  Document,
  Options,
  Values extends FieldValues,
> extends DocumentPartProps<Document, Options, Values> {
  /** The line's 0-based place in the form's lines. */
  index: number;
}

/** A form laid out in cards, with its Total and the buttons in a bar at the foot of the window. */
export interface DocumentFrame<Document, Options, Values extends FieldValues> {
  /**
   * The columns of its line grid between a line's number and its Hapus button; none for a
   * document without lines.
   */
  columns?: readonly LineColumn<DocumentLineProps<Document, Options, Values>>[];
  /** What is said under a line of the grid, across its columns; nothing for most lines. */
  Note?: FunctionComponent<DocumentLineProps<Document, Options, Values>>;
  /** A second grid under the lines, on rows of its own that stay closed while there are none. */
  more?: MoreRows<Document, Options, Values>;
  /** A part of its own under the grids, e.g. the Uang Muka Vendor a Tagihan Vendor deducts. */
  Section?: ComponentType<DocumentPartProps<Document, Options, Values>>;
  /** Stands beside the fields above the lines, e.g. the Termin pembayaran of the Customer. */
  Aside?: ComponentType<DocumentPartProps<Document, Options, Values>>;
  /** The document's Total in the bar, as a TotalFigure or BalanceFigures. */
  Total: ComponentType<DocumentPartProps<Document, Options, Values>>;
}

/** The second grid of a form, e.g. the Baris pengurang of a Tagihan Vendor. */
export interface MoreRows<Document, Options, Values extends FieldValues> {
  /** The form value the rows are held in, which server errors name too. */
  name: string;
  title: string;
  addLabel: string;
  /** Names a row's Hapus button. */
  removeLabel: (no: number) => string;
  /** Said once a row is removed, by the number it had. */
  removed: (no: number) => string;
  columns: readonly LineColumn<DocumentLineProps<Document, Options, Values>>[];
  emptyRow: () => object;
}

/**
 * What a document declares about its form; the module does the rest. A document with lines
 * declares `emptyLine` and `framed.columns`, and has a `lines` value; one without, such as a
 * Transfer Kas/Bank, declares neither and the form shows no lines.
 */
export interface DocumentFormDeclaration<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
> {
  document: SourceDocumentAdapter<Document>;
  text: DocumentFormText;
  idPrefix: string;
  fetchOptions: () => Promise<Options>;
  create: (body: Input) => Promise<Document>;
  update: (change: DocumentUpdate<Input>) => Promise<Document>;
  /** `options` for a rule that reads what the form offers, such as which Vendor is PKP. */
  resolver: (currency: Currency, options: Options) => Resolver<Values>;
  /** The values a new document starts from on `day` (with `options`, for one opened from another document), or a Draf's own. */
  defaults: (current: Document | undefined, day: string, options: Options) => DefaultValues<Values>;
  /**
   * Fields the form has an input for, in the order on screen: a failed save focuses the first
   * of them with an error. Server errors on any other field are shown above the form.
   */
  fields: (lineCount: number, moreCount: number, values: Values) => readonly Path<Values>[];
  /** `known` is what the parts of the form are drawn from, for a value worked out rather than typed. */
  toInput: (values: Values, known: { options: Options; saved: Document | undefined }) => Input;
  /** A line as the Tambah baris button adds it. */
  emptyLine?: () => object;
  /** The master records a Draf refers to, which its form shows even once deactivated. */
  held: (current: Document) => readonly (Ref | undefined)[];
  /** A new document filled with work to lose, as a copy is: leaving it asks first until it is saved. */
  filled?: boolean;
  /**
   * Said above a new document's form until it is saved, about the document it is filled from:
   * what was changed on the way, or why that one is not on it.
   */
  notice?: ReactNode;
  /**
   * The page a new document was opened from: Batal, and the way back when the form cannot be
   * loaded, lead there instead of to the list.
   */
  openedFrom?: { to: Destination; backLabel: string };
  /**
   * The header fields that have to be filled in, in order on screen: the form opens with the focus
   * on the first that is empty, or on the first of them when each is filled in.
   */
  focusFirstEmpty: readonly [Path<Values>, ...Path<Values>[]];
  /** The fields above the lines. */
  Header: ComponentType<DocumentPartProps<Document, Options, Values>>;
  framed: DocumentFrame<Document, Options, Values>;
  /**
   * Under the lines, what they add up to or what is wrong with it; the figures of a document
   * without lines. None when the bar says it all.
   */
  Totals?: ComponentType<DocumentPartProps<Document, Options, Values>>;
}

interface DocumentFormPageProps<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
> {
  form: DocumentFormDeclaration<Document, Options, Values, Input>;
  /** The Draf to change; a new document when left out. */
  id?: string;
}

/**
 * The create and edit form of a document with lines: it loads the Draf and the choices, keeps
 * the version the edit started from, places each server error on the field or line it names,
 * and saves, or saves and submits, the Draf.
 */
export function DocumentFormPage<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
>(props: DocumentFormPageProps<Document, Options, Values, Input>) {
  return (
    <RequirePermission permission={documentPermission(props.form.document, 'create')}>
      {props.id === undefined ? (
        <NewDocument form={props.form} />
      ) : (
        // Keyed by id only: a reload after a conflict must not wipe what the User typed.
        <EditDocument key={props.id} form={props.form} id={props.id} />
      )}
    </RequirePermission>
  );
}

function NewDocument<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
>({ form }: { form: DocumentFormDeclaration<Document, Options, Values, Input> }) {
  const cycle = cycleText(form.document);
  const options = useDocumentFormOptions(form.document, form.fetchOptions);
  const optionsError = useLoadFailure(options);
  if (options.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // Choices already loaded stay in use: the form, and what was typed into it, outlive a failed
  // load after it.
  if (options.data !== undefined) {
    return <DocumentForm form={form} options={options.data} />;
  }
  if (optionsError !== null) {
    return (
      <Unavailable
        title={form.text.newTitle}
        framed
        message={form.text.optionsFailed}
        retry={[options]}
        back={form.openedFrom?.to ?? { to: form.document.routes.list.to }}
        backLabel={form.openedFrom?.backLabel ?? cycle.backToList}
      />
    );
  }
  return <Loading title={form.text.newTitle} framed />;
}

function EditDocument<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
>({ form, id }: { form: DocumentFormDeclaration<Document, Options, Values, Input>; id: string }) {
  const cycle = cycleText(form.document);
  const current = useSourceDocument(form.document, id);
  const options = useDocumentFormOptions(form.document, form.fetchOptions);
  const currentError = useLoadFailure(current);
  const optionsError = useLoadFailure(options);
  const back = { to: form.document.routes.list.to };
  // Whether the form has been on screen. From then on a status change leaves it there, with what
  // was typed into it; a document that is no Draf when the form would open gets none.
  const [opened, setOpened] = useState(false);
  // A cached Draf may be out of date, so the form does not open while it is being loaded again.
  const checking = !opened && current.isFetching;

  if (
    current.error instanceof PermissionDeniedError ||
    options.error instanceof PermissionDeniedError
  ) {
    return <Forbidden />;
  }
  const title =
    current.data === undefined
      ? cycle.editDocumentTitle
      : form.text.editTitle(current.data.draft_code);
  // Said before the choices are in: loading them again would not make the document editable.
  if (!opened && current.data !== undefined && current.data.status !== 'DRAFT') {
    return (
      <Unavailable
        title={title}
        framed
        message={form.text.notDraft}
        back={back}
        backLabel={cycle.backToList}
      />
    );
  }
  if (current.data === undefined || options.data === undefined || checking) {
    const lostDocument =
      current.data === undefined && currentError !== null
        ? documentFailure(currentError, current, cycle)
        : undefined;
    const lostOptions =
      options.data === undefined && optionsError !== null
        ? { message: form.text.optionsFailed, retry: [options] }
        : undefined;
    const failure = lostDocument ?? lostOptions;
    if (failure === undefined) {
      return <Loading title={title} framed />;
    }
    // Coba lagi loads what failed, and nothing when the document is gone.
    const retry =
      lostDocument?.retry.length === 0
        ? []
        : [...(lostDocument?.retry ?? []), ...(lostOptions?.retry ?? [])];
    return (
      <Unavailable
        title={title}
        framed
        message={failure.message}
        retry={retry}
        back={back}
        backLabel={cycle.backToList}
      />
    );
  }
  if (!opened) {
    setOpened(true);
  }
  return <DocumentForm form={form} options={options.data} current={current.data} />;
}

interface DocumentFormProps<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
> {
  form: DocumentFormDeclaration<Document, Options, Values, Input>;
  options: Options;
  current?: Document;
}

function DocumentForm<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
>({ form: declaration, options, current }: DocumentFormProps<Document, Options, Values, Input>) {
  const { token } = theme.useToken();
  const { document, idPrefix, Header, framed, emptyLine, Totals } = declaration;
  const cycle = cycleText(document);
  const navigate = useNavigate();
  const me = useMe();
  const create = useDocumentChange(document, declaration.create);
  const update = useDocumentChange(document, declaration.update);
  const submit = useDocumentTransition(document, 'submit');
  // The Draf as this form last saved it: the one opened for editing, or the one its first save
  // created, so saving again updates it. It stays while `current` reloads, so what explains the
  // fields (labels, units, warnings) stays with what is in them, and its version is the one
  // this edit started from: a change saved by someone else meanwhile is reported as a conflict
  // instead of being overwritten.
  const [saved, setSaved] = useState(current);
  const save = saved === undefined ? create : update;
  const busy = save.isPending || submit.isPending;
  // The Draf was submitted, posted, or voided by someone else under the open form. This form's own
  // Simpan & ajukan changes the status too, on its way to the document's page.
  const ownSubmit = submit.isPending || submit.isSuccess;
  const changedDocument =
    current !== undefined && current.status !== 'DRAFT' && !ownSubmit ? current : undefined;
  const canSubmit = me.data !== undefined && can(me.data, documentPermission(document, 'submit'));
  const currency = current?.currency ?? options.currency;
  const form = useForm<Values>({
    resolver: declaration.resolver(currency, options),
    mode: 'onTouched',
    shouldFocusError: false,
    defaultValues: declaration.defaults(current, today(), options),
  });
  useFocusFirstEmpty(form, declaration.focusFirstEmpty);
  // Whether the last save was refused for what is in the form, which the bar then counts.
  const [refused, setRefused] = useState(false);
  // Saves refused only for the lines as a whole, whose message then takes the focus.
  const [refusedLines, setRefusedLines] = useState(0);
  const linesError =
    wholeLinesError(form.formState.errors) ??
    wholeLinesError(form.formState.errors, declaration.framed.more?.name);
  // A document without lines holds no `lines` value, so this stays empty and draws nothing. It is
  // switched off there: the empty list it would add counts as a change to the form.
  const lines = useFieldArray({
    control: linesControl(form.control),
    name: 'lines',
    disabled: emptyLine === undefined,
  });
  const { more } = framed;
  const moreName = more?.name ?? 'more';
  // Seen as `lines` is: append, insert and remove are all the module does with either.
  const moreRows = useFieldArray({
    control: linesControl(form.control),
    name: rowsName(moreName),
    disabled: more === undefined,
  });
  const title =
    current === undefined
      ? declaration.text.newTitle
      : declaration.text.editTitle(current.draft_code);
  usePageSubject(title);
  // Read when asked for: a part of the form may hold rows of its own, as `Section` does.
  const fieldsNow = () =>
    declaration.fields(lines.fields.length, moreRows.fields.length, form.getValues());
  const fields = fieldsNow();
  // The lines removed from a grid, the last one put back first. `after` is what the form held
  // without the line: while it still does, nothing else was typed and Ctrl Z is ours.
  const [removed, setRemoved] = useState<
    { isMore: boolean; index: number; line: object; after: string }[]
  >([]);
  const forgetRemoved = useCallback(() => {
    setRemoved([]);
  }, [setRemoved]);
  // The same object until one of them changes: a grid redraws its rows for a new one.
  const parts = useMemo(
    () => ({ form, options, saved, currency, idPrefix, onLinesReplaced: forgetRemoved }),
    [form, options, saved, currency, idPrefix, forgetRemoved],
  );
  const held = useMemo(
    () => heldRefs(saved === undefined ? [] : declaration.held(saved)),
    [saved, declaration],
  );
  const { remove } = lines;
  const { remove: removeFromMore } = moreRows;
  // Whether something was typed since the last removal, also what its isian has not taken yet.
  const typed = useRef(false);
  const lastRemoved = removed.at(-1);
  const { getValues } = form;
  const removeRow = useCallback(
    (isMore: boolean, index: number) => {
      const line = lineCopy(getValues(), isMore ? moreName : 'lines', index);
      (isMore ? removeFromMore : remove)(index);
      const after = JSON.stringify(getValues());
      typed.current = false;
      setRemoved((all) => [...all, { isMore, index, line, after }]);
    },
    [remove, removeFromMore, moreName, getValues, setRemoved],
  );
  const removeLine = useCallback(
    (index: number) => {
      removeRow(false, index);
    },
    [removeRow],
  );
  const removeMore = useCallback(
    (index: number) => {
      removeRow(true, index);
    },
    [removeRow],
  );
  const addButton = useRef<HTMLButtonElement>(null);
  const focusAddButton = useCallback(() => {
    addButton.current?.focus();
  }, []);
  const addMoreButton = useRef<HTMLButtonElement>(null);
  const focusAddMoreButton = useCallback(() => {
    addMoreButton.current?.focus();
  }, []);
  const serverError = submit.error ?? save.error;
  // Live, so the count falls as the User puts the fields right. A server error on no isian is
  // left out: it is said above the form, and there is nothing here to put right.
  const errorCount = refused
    ? fields.filter((name) => get(form.formState.errors, name) !== undefined).length +
      (linesError === undefined ? 0 : 1)
    : 0;
  // Nothing typed yet, but not saved either: what was filled in would be lost.
  const filled = saved === undefined && declaration.filled === true;
  const unsaved = useUnsavedChanges(form.formState.isDirty || filled);

  // Saves the Draf and, when asked, submits it too. A Draf the Posting Engine rejects stays
  // saved here, each rule it breaks shown on the field or line it names.
  const persist = (andSubmit: boolean) => {
    const saveDraft = async (values: Values) => {
      const body = declaration.toInput(values, { options, saved });
      // As typed, which the schema may have trimmed: what a later change is measured against.
      const typed = structuredClone(form.getValues());
      submit.reset();
      setRefused(false);
      try {
        let latest =
          saved === undefined
            ? await create.mutateAsync(body)
            : await update.mutateAsync({ id: saved.id, version: saved.version, body });
        setSaved(latest);
        form.resetDefaultValues(typed);
        if (andSubmit) {
          latest = await submit.mutateAsync({ id: latest.id, version: latest.version });
        }
        // A User who is leaving, or has left while this saved, goes where they chose.
        if (unsaved.saved()) {
          return;
        }
        // Saved: there is nothing to ask about.
        await navigate({
          ...document.routes.detail(latest.id),
          ignoreBlocker: true,
          state: { saveOutcome: andSubmit ? 'submitted' : 'saved' },
        });
      } catch (error) {
        placeServerErrors(error, fieldsNow(), form.setError);
        setRefused(error instanceof ServerValidationError);
      }
    };
    return form.handleSubmit(saveDraft, (errors) => {
      setRefused(true);
      const focused = focusFirstError(errors, fieldsNow(), form.setFocus);
      const wholeRows = wholeLinesError(errors) ?? wholeLinesError(errors, framed.more?.name);
      if (!focused && wholeRows !== undefined) {
        setRefusedLines((count) => count + 1);
      }
    });
  };
  // A second save asked for before the first is on its way would create a second Draf.
  const sending = useRef(false);
  const send = async (andSubmit: boolean) => {
    if (sending.current || changedDocument !== undefined) {
      return;
    }
    sending.current = true;
    try {
      await persist(andSubmit)();
    } finally {
      sending.current = false;
    }
  };
  useSaveKeys({
    save: () => void send(false),
    submit: canSubmit ? () => void send(true) : undefined,
  });

  // The columns of the line grid, on a form that has one.
  const gridColumns = emptyLine === undefined ? undefined : framed.columns;
  const { Total, Aside, Note, Section } = framed;
  const hasGrid = gridColumns !== undefined;
  const shortcuts = useMemo(
    () => formShortcuts({ grid: hasGrid, submit: canSubmit }),
    [hasGrid, canSubmit],
  );
  useScreenShortcuts(shortcuts.list);

  const messagesAbove = (
    <>
      <UnsavedChangesDialog changes={unsaved} />
      {saved === undefined && declaration.notice}
      <FailureMessage failure={changedDocument?.id}>
        {changedDocument !== undefined && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={text.statusChanged}
            description={
              <Link {...document.routes.detail(changedDocument.id)}>
                {text.openChangedDocument}
              </Link>
            }
          />
        )}
      </FailureMessage>
      {/* A save refused before the status was seen to change has nothing more to say: opening
          the form again, as its conflict message asks, would offer no form. */}
      <SaveErrors
        error={changedDocument === undefined ? serverError : null}
        fields={fields}
        conflictMessage={cycle.conflict}
        failedMessage={submit.error === null ? declaration.text.saveFailed : cycle.submitFailed}
      />
      <FailureMessage failure={refusedLines === 0 ? undefined : refusedLines}>
        {linesError !== undefined && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={linesError}
          />
        )}
      </FailureMessage>
    </>
  );
  const actions = (
    <>
      <Link
        {...(current === undefined
          ? (declaration.openedFrom?.to ?? document.routes.list)
          : document.routes.detail(current.id))}
      >
        {cycle.cancel}
      </Link>
      <Button
        type={canSubmit ? 'default' : 'primary'}
        icon={<FloppyDiskIcon aria-hidden />}
        loading={save.isPending && !submit.isPending}
        disabled={busy || changedDocument !== undefined}
        onClick={() => void send(false)}
      >
        {text.save}
      </Button>
      {canSubmit && (
        <Button
          type="primary"
          icon={<PaperPlaneTiltIcon aria-hidden />}
          loading={busy}
          disabled={changedDocument !== undefined}
          onClick={() => void send(true)}
        >
          {text.saveAndSubmit}
        </Button>
      )}
    </>
  );
  // A line added or put back takes the focus in its first isian.
  const addAndFocus = (formElement: Element, add: () => void) => {
    const before = new Set(isianOf(formElement));
    flushSync(add);
    isianOf(formElement)
      .find((element) => !before.has(element))
      ?.focus();
  };
  const appendLine = (formElement: Element) => {
    if (emptyLine !== undefined) {
      addAndFocus(formElement, () => {
        lines.append(emptyLine(), { shouldFocus: false });
      });
    }
  };
  const appendMore = (formElement: Element) => {
    if (more !== undefined) {
      addAndFocus(formElement, () => {
        moreRows.append(more.emptyRow(), { shouldFocus: false });
      });
    }
  };
  // Past the last isian of the form, the grid it stands in takes a row: the second one's own.
  const appendWhere = (formElement: Element, from: EventTarget) => {
    const inMore = from instanceof Element && from.closest('[data-more-rows]') !== null;
    (inMore ? appendMore : appendLine)(formElement);
  };
  const undoRemove = (formElement: Element) => {
    if (lastRemoved !== undefined) {
      addAndFocus(formElement, () => {
        const rows = lastRemoved.isMore ? moreRows : lines;
        const at = Math.min(lastRemoved.index, rows.fields.length);
        rows.insert(at, lastRemoved.line, { shouldFocus: false });
        setRemoved(removed.slice(0, -1));
      });
    }
  };
  // Where a grid's removed row is said, with the way back. The region stays while it says nothing,
  // so what it comes to say is read out.
  const removedStatus = (isMore: boolean, said: (no: number) => string) => (
    <Flex role="status" align="center">
      {lastRemoved?.isMore === isMore && (
        <>
          <Typography.Text type="secondary">{said(lastRemoved.index + 1)}</Typography.Text>
          <Button
            type="link"
            onClick={(event) => {
              const formElement = event.currentTarget.closest('form');
              if (formElement !== null) {
                undoRemove(formElement);
              }
            }}
          >
            {text.undo}
          </Button>
          <Typography.Text keyboard>{shortcuts.undoKeys}</Typography.Text>
        </>
      )}
    </Flex>
  );
  const header = (
    // The last row of fields keeps room below itself for a message.
    <Card styles={{ body: { paddingBottom: token.paddingXXS } }}>
      <Header {...parts} />
    </Card>
  );
  return (
    <Page title={title} paper={false}>
      {messagesAbove}
      {/* Saved by its buttons only: Enter in an input would leave a form half filled in. So no
          submit button and no onFinish, which a browser still reaches by Enter in a form with a
          single text input. */}
      <HeldRefs.Provider value={held}>
        <Form
          layout="vertical"
          aria-label={title}
          noValidate
          requiredMark={requiredMark}
          onKeyDownCapture={(event) => {
            if (
              withCommand(event) &&
              event.key.toLowerCase() === 'z' &&
              !typed.current &&
              lastRemoved?.after === JSON.stringify(getValues())
            ) {
              // Instead of the isian's own undo, which has nothing typed since to take back.
              event.preventDefault();
              undoRemove(event.currentTarget);
              return;
            }
            beforeIsian(event, () => {
              appendWhere(event.currentTarget, event.target);
            });
          }}
          onInputCapture={() => {
            typed.current = true;
          }}
          onKeyDown={(event) => {
            const { currentTarget: formElement, target } = event;
            afterIsian(event, () => {
              appendWhere(formElement, target);
            });
          }}
          // What takes the focus is brought out from under the bar and the column names, which a
          // browser does not do for what already lies inside the window.
          {...(styles.form !== undefined && { rootClassName: styles.form })}
          onFocus={(event) => {
            event.target.scrollIntoView({ block: 'nearest' });
          }}
        >
          {Aside === undefined ? (
            header
          ) : (
            <div className={styles.head}>
              {header}
              <Card>
                <Aside {...parts} />
              </Card>
            </div>
          )}
          {gridColumns !== undefined ? (
            <Card styles={{ body: { padding: token.paddingSM } }}>
              <div data-own-end={more === undefined ? undefined : true}>
                <LineGrid
                  columns={gridColumns}
                  shared={parts}
                  ids={lines.fields.map(({ id }) => id)}
                  onRemove={removeLine}
                  onEmptied={focusAddButton}
                  Note={Note}
                />
              </div>
              {removedStatus(false, text.lineRemoved)}
              <div className={styles.underLines}>
                <Flex align="center" gap={token.marginSM} wrap>
                  <Button
                    ref={addButton}
                    type="link"
                    icon={<PlusIcon aria-hidden />}
                    onClick={(event) => {
                      const formElement = event.currentTarget.closest('form');
                      if (formElement !== null) {
                        appendLine(formElement);
                      }
                    }}
                  >
                    {text.addLine}
                  </Button>
                  <KeyHints hints={shortcuts.lineHints} />
                </Flex>
                {more === undefined && Totals !== undefined && <Totals {...parts} />}
              </div>
              {more !== undefined && (
                <>
                  <div data-more-rows role="group" aria-label={more.title}>
                    {moreRows.fields.length > 0 && (
                      <>
                        <RowsTitle>{more.title}</RowsTitle>
                        <LineGrid
                          label={more.title}
                          removeLabel={more.removeLabel}
                          columns={more.columns}
                          shared={parts}
                          ids={moreRows.fields.map(({ id }) => id)}
                          onRemove={removeMore}
                          onEmptied={focusAddMoreButton}
                        />
                      </>
                    )}
                    {removedStatus(true, more.removed)}
                    <Button
                      ref={addMoreButton}
                      type="link"
                      icon={<PlusIcon aria-hidden />}
                      onClick={(event) => {
                        const formElement = event.currentTarget.closest('form');
                        if (formElement !== null) {
                          appendMore(formElement);
                        }
                      }}
                    >
                      {more.addLabel}
                    </Button>
                  </div>
                  {Section !== undefined && <Section {...parts} />}
                  {Totals !== undefined && (
                    <div className={styles.underLines}>
                      <div />
                      <Totals {...parts} />
                    </div>
                  )}
                </>
              )}
            </Card>
          ) : (
            Totals !== undefined && (
              <Card>
                <Totals {...parts} />
              </Card>
            )
          )}
          <FormBar
            errorCount={errorCount}
            submitCount={form.formState.submitCount}
            total={<Total {...parts} />}
            hints={<KeyHints hints={shortcuts.saveHints} />}
          >
            {actions}
          </FormBar>
        </Form>
      </HeldRefs.Provider>
    </Page>
  );
}
