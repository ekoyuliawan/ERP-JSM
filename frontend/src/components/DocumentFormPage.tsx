import { zodResolver } from '@hookform/resolvers/zod';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, ConfigProvider, Flex, Form, Typography, theme } from 'antd';
import {
  type ComponentType,
  type FunctionComponent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  type DefaultValues,
  type FieldValues,
  type Path,
  type UseFormReturn,
  get,
  useForm,
} from 'react-hook-form';
import type { z } from 'zod';

import { AskedAhead } from '../hooks/useAskedAhead';
import { useMe } from '../hooks/useAuth';
import { noLineMark, useDropNoLineMark } from '../hooks/useDropNoLineMark';
import { FirstDrawing, useFirstDrawing } from '../hooks/useFirstDrawing';
import { useFocusFirstEmpty } from '../hooks/useFocusFirstEmpty';
import { useLineEdits } from '../hooks/useLineEdits';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { usePageSubject } from '../hooks/usePageSubject';
import { useSaveKeys } from '../hooks/useSaveKeys';
import { usePageHelp, useScreenShortcuts } from '../hooks/useScreenShortcuts';
import {
  useDocumentChange,
  useDocumentFormOptions,
  useDocumentTransition,
  useSourceDocument,
} from '../hooks/useSourceDocument';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { Currency } from '../lib/api/client';
import {
  PermissionDeniedError,
  ServerValidationError,
  VersionConflictError,
} from '../lib/api/errors';
import type { DocumentUpdate } from '../lib/api/sourceDocumentApi';
import { formatClock, today } from '../lib/dates';
import {
  type Ref,
  lineFieldPath,
  heldRefs,
  isBlankLine,
  lineCopy,
  linesOf,
} from '../lib/documentForm';
import { focusFirstError, wholeLinesError, wholeLinesWords } from '../lib/errorFocus';
import { afterIsian, beforeIsian, isianOf } from '../lib/formKeys';
import { CopyAbove, Unpicked } from '../lib/lineCells';
import { messages } from '../lib/messages';
import { type HelpEntry, OpenHelpContext } from '../lib/pageHelp';
import { workScrollerId } from '../lib/pageScroller';
import { can } from '../lib/permissions';
import { documentFailure } from '../lib/queryState';
import {
  amongBlankLines,
  asSentence,
  placeServerErrors,
  wordsAfterName,
} from '../lib/serverErrors';
import { formShortcuts, withCommand } from '../lib/shortcuts';
import {
  type Destination,
  type SourceDocumentAdapter,
  cycleText,
  documentPermission,
} from '../lib/sourceDocuments';
import { shortFormQuery, shortHeadTheme } from '../theme';
import { HeldRefs } from './DocumentFormFields';
import styles from './DocumentFormPage.module.css';
import { DocumentStatusLabel } from './DocumentStatusLabel';
import { ErrorSteps, type FormMistake } from './ErrorSteps';
import { FailureMessage } from './FailureMessage';
import { Forbidden } from './Forbidden';
import { FormBar } from './FormBar';
import { ReturnedBanner } from './ReturnedBanner';
import { KeyHints } from './KeyHints';
import { type LineColumn, LineGrid } from './LineGrid';
import type { LineActions } from './LineMenu';
import { Page } from './Page';
import { requiredMark } from './RequiredMark';
import { ReloadableConflict } from './ReloadableConflict';
import { RequirePermission } from './RequirePermission';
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

/** The rows picked from a list, such as the invoices a Penerimaan settles. */
export interface Picks {
  /** Puts `line`, or a run of lines, among the lines, from line `at`. */
  pick: (at: number, line: object | object[]) => void;
  /** Takes line `index` out; Urungkan puts it back. */
  unpick: (index: number) => void;
  /** Puts `lines` in place of every line, such as those the Tunai diterima reaches. */
  replace: (lines: readonly object[]) => void;
  /** Takes every line out; Urungkan puts them back. */
  clear: () => void;
}

/** What the parts of a form whose lines are picked from a list are given. */
export type PickPartProps<Document, Options, Values extends FieldValues> = DocumentPartProps<
  Document,
  Options,
  Values
> & {
  picks: Picks;
  /** What the rows not picked are narrowed to. */
  search: string;
  onSearch: (search: string) => void;
};

/**
 * Lines picked from a list shown whole, each with a checkbox, instead of added one by one: such a
 * form has `emptyLine` and no `columns`.
 */
export interface PickedRows<Document, Options, Values extends FieldValues> {
  /** The table of every row, in place of the line grid: a PickGrid. */
  Grid: ComponentType<PickPartProps<Document, Options, Values>>;
  /** What stands under it: what fills it, its search, and what is wrong with its figures. */
  Strip: ComponentType<PickPartProps<Document, Options, Values>>;
  /** Names a line as its row does, such as by the number of its invoice. */
  lineName: (line: object) => string;
}

export interface DocumentLineProps<
  Document,
  Options,
  Values extends FieldValues,
> extends DocumentPartProps<Document, Options, Values> {
  /** The line's 0-based place in the form's lines. */
  index: number;
}

/**
 * A form as tall as the window: its fields, its grid, which scrolls by itself, and the figures and
 * buttons in a bar at the foot.
 */
export interface DocumentFrame<Document, Options, Values extends FieldValues> {
  /**
   * The columns of its line grid between a line's number and its Hapus button; none for a
   * document without lines.
   */
  columns?: readonly LineColumn<DocumentLineProps<Document, Options, Values>>[];
  /** For lines picked from a list, in place of `columns`. */
  pick?: PickedRows<Document, Options, Values>;
  /** What is said under a line of the grid, across its columns; nothing for most lines. */
  Note?: FunctionComponent<DocumentLineProps<Document, Options, Values>>;
  /**
   * Note stands in a lane of its own under the grid, for one line at a time, such as the taxes of
   * the line being typed in.
   */
  lane?: true;
  /** A second set of rows under the lines, in the same grid, closed while there are none. */
  more?: MoreRows<Document, Options, Values>;
  /** A part of its own under the grid, e.g. the Uang Muka Vendor a Tagihan Vendor deducts. */
  Section?: ComponentType<
    DocumentPartProps<Document, Options, Values> & { isOpen: boolean; onOpen: () => void }
  >;
  /** Beside Tambah baris: the button that opens Section, when it starts closed. */
  SectionToggle?: ComponentType<
    DocumentPartProps<Document, Options, Values> & { isOpen: boolean; onToggle: () => void }
  >;
  /**
   * Each line names something no other line may, such as the invoice it settles, so a line is not
   * offered to be copied.
   */
  namesOnce?: true;
  /**
   * Under the fields above the lines, on a line of its own, e.g. the Customer's Termin; in a short
   * window beside the last of them, where there is room. Its root is a section.
   */
  Aside?: ComponentType<DocumentPartProps<Document, Options, Values>>;
  /** The document's Total in the bar, with the figures it is worked out from: a TotalFigure. */
  Total: ComponentType<DocumentPartProps<Document, Options, Values>>;
}

/** The second set of rows of a form, e.g. the Baris pengurang of a Tagihan Vendor. */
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

/** Whether a document can be submitted as it stands, by what its form knows. */
export interface Standing {
  /** Said in the bar. */
  said?: string;
  /** Keeps the form from being ready. */
  blocks: boolean;
  /** Marks `said` as a warning, which takes the line under what is still to be filled in. */
  warns?: boolean;
  /**
   * What is still to be filled in before Ajukan, such as "Baris 5 belum lengkap". The Draf is saved
   * without it, and the bar says both once nothing else is in the way.
   */
  lacking?: string;
  /** Said under that, each on its own: what the User may want to look at. */
  notes?: readonly string[];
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
  /** What a Draf is checked by; `options` for a rule that reads them, such as which Vendor is PKP. */
  schema: (currency: Currency, options: Options) => z.ZodType<Values, Values>;
  /** The values a new document starts from on `day` (with `options`, for one opened from another document), or a Draf's own. */
  defaults: (current: Document | undefined, day: string, options: Options) => DefaultValues<Values>;
  /**
   * Fields the form has an input for, in the order on screen: a failed save focuses the first
   * of them with an error. Server errors on any other field are shown above the form.
   */
  fields: (lineCount: number, moreCount: number, values: Values) => readonly Path<Values>[];
  /** `known` is what the parts of the form are drawn from, for a value worked out rather than typed. */
  toInput: (values: Values, known: { options: Options; saved: Document | undefined }) => Input;
  /**
   * A hook: whether what a saved Draf's figures are read against has been answered, such as the
   * invoices a payment settles. Until then the form is not drawn, as it would move once that came
   * (#749). A load that failed is answered too: the form says so itself. `draft` is none while it
   * is still being read.
   */
  useAnswered?: (draft: Document | undefined) => boolean;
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
  /** What Bantuan answers on this form, where it has more to say than on any form. */
  help?: readonly HelpEntry[];
  /**
   * The header fields that have to be filled in, in order on screen: the form opens with the focus
   * on the first that is empty, or on the first of them when each is filled in.
   */
  focusFirstEmpty: readonly [Path<Values>, ...Path<Values>[]];
  /**
   * What the form can tell about submitting it that its schema does not hold against a Draf, such
   * as a journal that does not balance or a payment above what is owed. A document without its
   * lines needs no telling.
   */
  useStanding?: (parts: DocumentPartProps<Document, Options, Values>) => Standing | undefined;
  /**
   * A line with nothing filled in is not saved, and leaves the form on saving, but not on Ctrl S:
   * that stays on the form, where such a line may hold the focus.
   */
  dropsBlankLines?: boolean;
  /**
   * On a document the server submits only with a line: what Simpan & ajukan asked without one is
   * refused with, before anything is sent. `field` is the first isian a line needs, marked on the
   * first blank line; lines removed below `least` (1) are put back. Lines picked from a list have
   * `after`.
   */
  needsLine?:
    | { message: string; field: string; least?: number; after?: never }
    // `after` is the choice that brings the rows: until it is made there is none to ask for.
    | { message: string; field?: never; least?: never; after: Path<Values> };
  /**
   * On a document without lines that a Draf may leave without its value: the header fields Simpan &
   * ajukan is refused without, before anything is sent.
   */
  needsFilled?: readonly { field: Path<Values>; message: string }[];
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

const useNothingToAnswer = () => true;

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
  const { useAnswered = useNothingToAnswer } = form;
  const answered = useAnswered(current.data);
  const back = { to: form.document.routes.list.to };
  // Whether the form has been on screen. From then on a status change leaves it there, with what
  // was typed into it; a document that is no Draf when the form would open gets none.
  const [opened, setOpened] = useState(false);
  // Counts the Buka versi terbaru that went through: each starts the form over from what it loaded.
  const [reloads, setReloads] = useState(0);
  // A load that fails keeps what was typed, and the message with its button.
  const openLatest = async () => {
    const loaded = await Promise.all([current.refetch(), options.refetch()]);
    if (loaded.every(({ isSuccess }) => isSuccess)) {
      setReloads((count) => count + 1);
    }
  };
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
  if (
    current.data === undefined ||
    options.data === undefined ||
    checking ||
    // Only before it opens: a Pelanggan chosen in the open form holds nothing back.
    (!opened && !answered)
  ) {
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
  return (
    <AskedAhead value>
      <DocumentForm
        key={reloads}
        form={form}
        options={options.data}
        current={current.data}
        reloading={current.isFetching}
        onReload={openLatest}
      />
    </AskedAhead>
  );
}

/** Where a save leads: the Draf's page, the same once submitted, or nowhere. */
type SaveWay = 'open' | 'submit' | 'stay';

interface DocumentFormProps<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
> {
  form: DocumentFormDeclaration<Document, Options, Values, Input>;
  options: Options;
  current?: Document;
  reloading?: boolean;
  /** Takes the Draf as someone else saved it; a new document has its edit page to go to. */
  onReload?: () => Promise<void>;
}

function DocumentForm<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
>({
  form: declaration,
  options,
  current,
  reloading = false,
  onReload,
}: DocumentFormProps<Document, Options, Values, Input>) {
  const { token } = theme.useToken();
  const isShort = useMediaQuery(shortFormQuery);
  const isFirstDrawing = useFirstDrawing();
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
  const schema = declaration.schema(currency, options);
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    shouldFocusError: false,
    defaultValues: declaration.defaults(current, today(), options),
  });
  useFocusFirstEmpty(form, declaration.focusFirstEmpty);
  useDropNoLineMark(form, declaration.needsLine?.field, declaration.needsLine?.least ?? 1);
  // Whether the last save was refused for what is in the form, which the bar then counts.
  const [refused, setRefused] = useState(false);
  // Whether the last save asked to submit, on a form whose lines are picked from a list.
  const [askedUnpicked, setAskedUnpicked] = useState(false);
  const work = useRef<HTMLDivElement>(null);
  const focusFirstPick = () => {
    work.current
      ?.querySelector<HTMLElement>('tbody input[type="checkbox"]:not(:disabled)')
      ?.focus();
  };
  // Saves refused only for the lines as a whole, whose message then takes the focus.
  const [refusedLines, setRefusedLines] = useState(0);
  const linesError =
    wholeLinesError(form.formState.errors) ??
    wholeLinesError(form.formState.errors, declaration.framed.more?.name);
  const linesWords =
    wholeLinesWords(form.formState.errors) ??
    wholeLinesWords(form.formState.errors, declaration.framed.more?.name);
  const { more, pick } = framed;
  const edits = useLineEdits(form, { emptyLine, moreName: more?.name });
  const title =
    current === undefined
      ? declaration.text.newTitle
      : declaration.text.editTitle(current.draft_code);
  usePageSubject(title);
  // Read when asked for: a part of the form may hold rows of its own, as `Section` does.
  const fieldsNow = () =>
    declaration.fields(edits.lineIds.length, edits.moreIds.length, form.getValues());
  const fields = fieldsNow();
  // The same object until one of them changes: a grid redraws its rows for a new one.
  const parts = useMemo(
    () => ({ form, options, saved, currency, idPrefix, onLinesReplaced: edits.forget }),
    [form, options, saved, currency, idPrefix, edits.forget],
  );
  const held = useMemo(
    () => heldRefs(saved === undefined ? [] : declaration.held(saved)),
    [saved, declaration],
  );
  const { removeRow, copyLine, insertLine, moveLine, pickLine, replaceLines, clearLines } = edits;
  const picks = useMemo<Picks>(
    () => ({
      pick: pickLine,
      unpick: (index) => {
        removeRow(false, index);
      },
      replace: replaceLines,
      clear: clearLines,
    }),
    [clearLines, pickLine, removeRow, replaceLines],
  );
  const [search, setSearch] = useState('');
  const pickParts = useMemo(
    () => ({ ...parts, picks, search, onSearch: setSearch }),
    [parts, picks, search],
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
  const lineActions = useMemo<LineActions>(
    () => ({
      copy: framed.namesOnce === true ? undefined : copyLine,
      insert: insertLine,
      move: moveLine,
    }),
    [framed.namesOnce, copyLine, insertLine, moveLine],
  );
  const addButton = useRef<HTMLButtonElement>(null);
  const focusAddButton = useCallback(() => {
    addButton.current?.focus();
  }, []);
  const addMoreButton = useRef<HTMLButtonElement>(null);
  const focusAddMoreButton = useCallback(() => {
    addMoreButton.current?.focus();
  }, []);
  const [isSectionOpen, setSectionOpen] = useState(false);
  const serverError = submit.error ?? save.error;
  // What a picked line is called, by its place among the lines; none where lines are numbered.
  const lineNameOf =
    pick === undefined
      ? undefined
      : (index: number) => pick.lineName(lineCopy(form.getValues(), 'lines', index));
  // What each field wrong at the last refusal is called.
  const [labels, setLabels] = useState<ReadonlyMap<string, string>>(new Map());
  // Live, so the count falls as the User puts the fields right. A server error on no isian is
  // left out: it is said above the form, and there is nothing here to put right.
  const { needsLine } = declaration;
  const unpicked =
    askedUnpicked &&
    edits.lineIds.length === 0 &&
    needsLine?.after !== undefined &&
    form.getValues(needsLine.after) !== ''
      ? needsLine.message
      : undefined;
  const mistakes: FormMistake[] = refused
    ? [
        ...fields.flatMap((name) => {
          const wrong = wordsAfterName(get(form.formState.errors, name));
          return wrong !== undefined
            ? [{ name, said: whereWrong(name, wrong, labels.get(name), more, lineNameOf) }]
            : [];
        }),
        ...(linesWords === undefined
          ? []
          : [{ name: wholeLines, said: text.errorInAllLines(linesWords) }]),
        ...(unpicked === undefined ? [] : [{ name: wholeLines, said: unpicked }]),
      ]
    : [];
  const goToMistake = (name: string) => {
    const field = fields.find((candidate) => candidate === name);
    if (field !== undefined) {
      form.setFocus(field);
    } else if (unpicked !== undefined) {
      focusFirstPick();
    } else {
      setRefusedLines((count) => count + 1);
    }
  };
  // Nothing typed yet, but not saved either: what was filled in would be lost.
  const filled = saved === undefined && declaration.filled === true;
  // When the Draf was saved by a save that stayed on the form; none while another is on its way.
  const [savedAt, setSavedAt] = useState<string>();
  const unsaved = useUnsavedChanges(form.formState.isDirty || filled, {
    savedInPlace: savedAt !== undefined,
  });
  // Saves the Draf, submitting it too or staying on the form with it as `way` says. A Draf the
  // Posting Engine rejects stays saved here, each rule it breaks shown on the field or line it
  // names.
  const persist = (way: SaveWay, onSaved: () => void) => {
    // Refused here, so no Draf is left behind by a Simpan & ajukan the server would not take.
    const needed = way === 'submit' ? declaration.needsLine : undefined;
    const least = needed?.least ?? 1;
    const rows = () => linesOf(form.getValues());
    const tooFewLines = () =>
      needed !== undefined && rows().filter((line) => !isBlankLine(line)).length < least;
    // Lines were removed below what is needed: put back to be filled in, as a new form has them.
    if (needed?.field !== undefined && emptyLine !== undefined && rows().length < least) {
      const emptied = rows().length === 0;
      flushSync(() => {
        for (let count = rows().length; count < least; count += 1) {
          edits.append(emptyLine(), { shouldFocus: false });
        }
      });
      // With every line removed, the last is not offered back beside the one put in its place.
      if (emptied) {
        edits.forget();
      }
    }
    // The isian on the first blank line, which may not be among the fields of this render yet.
    const blankLinePath = (field: string) =>
      lineFieldPath<Values>(Math.max(rows().findIndex(isBlankLine), 0), field);
    const unfilled = () =>
      way === 'submit'
        ? (declaration.needsFilled ?? []).filter(
            ({ field }) => String(form.getValues(field)).trim() === '',
          )
        : [];
    const isShort = () => tooFewLines() || unfilled().length > 0;
    const markShort = () => {
      for (const { field, message } of unfilled()) {
        if (!form.getFieldState(field).invalid) {
          form.setError(field, { message });
        }
      }
      if (!tooFewLines()) {
        return;
      }
      if (needed?.field === undefined) {
        setAskedUnpicked(true);
        return;
      }
      const name = blankLinePath(needed.field);
      if (!form.getFieldState(name).invalid) {
        form.setError(name, { type: noLineMark, message: needed.message });
      }
    };
    // The first isian on screen that is wrong, or else the first row that can be picked.
    const focusWrong = () => {
      const first = fieldsNow().find((name) => form.getFieldState(name).invalid);
      if (first !== undefined) {
        form.setFocus(first);
      } else if (needed?.field === undefined) {
        focusFirstPick();
      } else {
        form.setFocus(blankLinePath(needed.field));
      }
    };
    const saveDraft = async (values: Values) => {
      if (isShort()) {
        markShort();
        setRefused(true);
        focusWrong();
        return;
      }
      const body = declaration.toInput(values, { options, saved });
      // Before the refusals of the server are placed, which number the lines as they were saved.
      if (declaration.dropsBlankLines === true && way !== 'stay') {
        edits.dropBlankLines();
      }
      // As typed, which the schema may have trimmed: what a later change is measured against.
      const typed = structuredClone(form.getValues());
      submit.reset();
      setRefused(false);
      setSavedAt(undefined);
      try {
        let latest =
          saved === undefined
            ? await create.mutateAsync(body)
            : await update.mutateAsync({ id: saved.id, version: saved.version, body });
        setSaved(latest);
        form.resetDefaultValues(typed);
        if (way === 'submit') {
          latest = await submit.mutateAsync({ id: latest.id, version: latest.version });
        }
        onSaved();
        if (way === 'stay') {
          // A leaving asked for while this saved goes on by itself (savedInPlace).
          setSavedAt(formatClock(new Date()));
          return;
        }
        // A User who is leaving, or has left while this saved, goes where they chose.
        if (unsaved.saved()) {
          return;
        }
        // Saved: there is nothing to ask about.
        await navigate({
          ...document.routes.detail(latest.id),
          ignoreBlocker: true,
          state: { saveOutcome: way === 'submit' ? 'submitted' : 'saved' },
        });
      } catch (error) {
        // A form that stayed still has its blank lines, which the server did not get.
        const placed =
          way === 'stay' && declaration.dropsBlankLines === true
            ? amongBlankLines(error, typed)
            : error;
        setLabels(labelsOf(fieldsNow()));
        placeServerErrors(placed, fieldsNow(), form.setError);
        setRefused(error instanceof ServerValidationError);
      }
    };
    setAskedUnpicked(false);
    return form.handleSubmit(saveDraft, (errors) => {
      setLabels(labelsOf(fieldsNow()));
      setRefused(true);
      let focused: boolean;
      if (isShort()) {
        markShort();
        focusWrong();
        focused = true;
      } else {
        focused = focusFirstError(errors, fieldsNow(), form.setFocus);
      }
      const wholeRows = wholeLinesError(errors) ?? wholeLinesError(errors, framed.more?.name);
      if (!focused && wholeRows !== undefined) {
        setRefusedLines((count) => count + 1);
      }
    });
  };
  // A second save asked for before the first is on its way would create a second Draf.
  const sending = useRef(false);
  // Whether it went through, which the question asked on leaving needs to know.
  const send = async (way: SaveWay) => {
    if (sending.current || changedDocument !== undefined) {
      return false;
    }
    sending.current = true;
    let done = false;
    try {
      await persist(way, () => {
        done = true;
      })();
    } finally {
      sending.current = false;
    }
    return done;
  };
  // A save already on its way is not sent again, and a document no longer a Draf cannot be.
  const canSaveOnLeave = !busy && changedDocument === undefined;
  const saveOnLeave = async () => {
    if (!(await send('open'))) {
      unsaved.stay();
    }
  };
  useSaveKeys({
    save: () => void send('stay'),
    submit: canSubmit ? () => void send('submit') : undefined,
  });

  // The columns of the line grid, on a form that has one.
  const gridColumns = emptyLine === undefined ? undefined : framed.columns;
  const { Aside, Note, Section, SectionToggle } = framed;
  // Something stands under the lines, so they end where they end and the sums come last.
  const gridGoesOn = more !== undefined || Section !== undefined;
  const hasGrid = gridColumns !== undefined || pick !== undefined;
  const moreGrid = useMemo(
    () =>
      more && {
        title: more.title,
        columns: more.columns,
        ids: edits.moreIds,
        onRemove: removeMore,
        onEmptied: focusAddMoreButton,
        removeLabel: more.removeLabel,
      },
    [more, edits.moreIds, removeMore, focusAddMoreButton],
  );
  const isPicked = pick !== undefined;
  const shortcuts = useMemo(
    () => formShortcuts({ grid: hasGrid, picked: isPicked, submit: canSubmit }),
    [hasGrid, isPicked, canSubmit],
  );
  useScreenShortcuts(shortcuts.list);
  usePageHelp(declaration.help ?? messages.help.form);
  const openHelp = useContext(OpenHelpContext);

  const openLatest = async () => {
    if (onReload !== undefined) {
      await onReload();
    } else if (saved !== undefined) {
      await navigate({ ...document.routes.edit(saved.id), ignoreBlocker: true });
    }
  };
  // Who saved over this edit: known once the latest version is in.
  const changer =
    current !== undefined && saved !== undefined && current.version > saved.version
      ? current.trail.updated_by.name
      : undefined;
  const messagesAbove = (
    <>
      <UnsavedChangesDialog
        changes={unsaved}
        title={
          !canSaveOnLeave
            ? messages.unsavedChanges.discardTitle(title)
            : saved === undefined
              ? messages.unsavedChanges.saveNewTitle(document.label)
              : messages.unsavedChanges.saveTitle(saved.draft_code)
        }
        onSave={canSaveOnLeave ? saveOnLeave : undefined}
      />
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
      {changedDocument === undefined && serverError instanceof VersionConflictError ? (
        <ReloadableConflict
          failure={serverError}
          message={messages.changedBy(cycle.changedByOther, changer)}
          reloading={reloading}
          onReload={openLatest}
          losesInput={form.formState.isDirty}
        />
      ) : (
        <SaveErrors
          error={changedDocument === undefined ? serverError : null}
          fields={fields}
          conflictMessage={cycle.conflict}
          failedMessage={submit.error === null ? declaration.text.saveFailed : cycle.submitFailed}
        />
      )}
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
  const actions = (isReady: boolean) => (
    <>
      <Link
        {...(current === undefined
          ? (declaration.openedFrom?.to ?? document.routes.list)
          : document.routes.detail(current.id))}
      >
        {cycle.cancel}
      </Link>
      <Button
        type={!canSubmit && isReady ? 'primary' : 'default'}
        loading={save.isPending && !submit.isPending}
        disabled={busy || changedDocument !== undefined}
        onClick={() => void send('open')}
      >
        {text.save}
      </Button>
      {canSubmit && (
        <Button
          type={isReady ? 'primary' : 'default'}
          loading={busy}
          disabled={changedDocument !== undefined}
          onClick={() => void send('submit')}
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
  // Picked lines are the rows of their list: there is none to add.
  const appendLine = (formElement: Element) => {
    if (emptyLine !== undefined && pick === undefined) {
      addAndFocus(formElement, () => {
        edits.append(emptyLine(), { shouldFocus: false });
      });
    }
  };
  const appendMore = (formElement: Element) => {
    if (more !== undefined) {
      addAndFocus(formElement, () => {
        edits.appendMore(more.emptyRow(), { shouldFocus: false });
      });
    }
  };
  // Past the last isian of the form, the grid it stands in takes a row: the second one's own.
  const appendWhere = (formElement: Element, from: EventTarget) => {
    const inMore = from instanceof Element && from.closest('[data-more-rows]') !== null;
    (inMore ? appendMore : appendLine)(formElement);
  };
  // Taking back a removal puts the row back, with the focus; what had it otherwise keeps it, or
  // the line beside it does, where the row that had it is gone.
  const { last } = edits;
  const undoLast = (formElement: Element) => {
    const column = window.document.activeElement?.closest('td')?.cellIndex;
    addAndFocus(formElement, edits.undo);
    if (last !== undefined && !formElement.contains(window.document.activeElement)) {
      // The line that was copied, or the one an empty line was put above, in the same column.
      const at =
        last.kind === 'copied'
          ? last.index - 1
          : last.kind === 'moved'
            ? last.from
            : last.kind === 'cleared'
              ? 0
              : last.index;
      const row = formElement.querySelector<HTMLTableRowElement>(`tr[data-line="${String(at)}"]`);
      const cell = column === undefined ? undefined : row?.cells[column];
      [cell, row, formElement]
        .flatMap((place) => (place instanceof Element ? isianOf(place) : []))[0]
        ?.focus();
    }
  };
  // Where what was done to a grid's rows is said, with the way back. The region stays while it says
  // nothing, so what it comes to say is read out.
  const editStatus = (isMore: boolean) => (
    <Flex role="status" align="center">
      {last !== undefined && (last.kind === 'removed' && last.isMore) === isMore && (
        <>
          <Typography.Text type="secondary">
            {pick !== undefined && last.kind === 'removed'
              ? text.unpicked(pick.lineName(last.line))
              : editSaid(last, more)}
          </Typography.Text>
          {/* Only a removal: what was typed since would go with any other. */}
          {(last.kind === 'removed' || last.kind === 'cleared') && (
            <>
              <Button
                type="link"
                size="small"
                onClick={(event) => {
                  const formElement = event.currentTarget.closest('form');
                  if (formElement !== null) {
                    undoLast(formElement);
                  }
                }}
              >
                {text.undo}
              </Button>
              <Typography.Text keyboard>{shortcuts.undoKeys}</Typography.Text>
            </>
          )}
        </>
      )}
    </Flex>
  );
  const inForm = (act: (formElement: Element) => void) => (event: MouseEvent<HTMLElement>) => {
    const formElement = event.currentTarget.closest('form');
    if (formElement !== null) {
      act(formElement);
    }
  };
  const isWrong = mistakes.length > 0;
  // react-hook-form works `isValid` out only after the first drawing, so until something is
  // changed the schema is asked at once: the bar would first say "Belum lengkap" (#749). Read all
  // the same, which is what has react-hook-form work it out.
  const { isDirty, isValid: checkedValid } = form.formState;
  const isValid = isDirty ? checkedValid : schema.safeParse(form.getValues()).success;
  return (
    <Page
      title={title}
      // Where the document stands, as its own page says it; a new one stands nowhere yet.
      note={
        current !== undefined && (
          // In the colour of text, as on the document's own page, not that of a note.
          <Typography.Text>
            <DocumentStatusLabel
              status={current.status}
              approval={current.approval_state}
              returned={current.trail.returned_by !== undefined}
            />
          </Typography.Text>
        )
      }
      fill
    >
      {saved?.status === 'DRAFT' && changedDocument === undefined && (
        <ReturnedBanner trail={saved.trail} banner />
      )}
      <div className={styles.messages}>{messagesAbove}</div>
      {/* Saved by its buttons only: Enter in an input would leave a form half filled in. So no
          submit button and no onFinish, which a browser still reaches by Enter in a form with a
          single text input. */}
      <FirstDrawing value={isFirstDrawing}>
        <HeldRefs.Provider value={held}>
          {/* A picked line has nothing to take from the one above it. */}
          <CopyAbove.Provider value={pick === undefined ? edits.copyAbove : copyNothing}>
            <Unpicked value={refused ? unpicked : undefined}>
              <Form
                layout="vertical"
                aria-label={title}
                noValidate
                requiredMark={requiredMark}
                onKeyDownCapture={(event) => {
                  const key = withCommand(event) ? event.key.toLowerCase() : '';
                  if (key === 'd') {
                    // The browser's bookmark; the cell it is pressed in does the copying.
                    event.preventDefault();
                  }
                  if (key === 'z' && edits.isUndoable()) {
                    // Instead of the isian's own undo, which has nothing typed since to take back.
                    event.preventDefault();
                    undoLast(event.currentTarget);
                    return;
                  }
                  beforeIsian(event, () => {
                    appendWhere(event.currentTarget, event.target);
                  });
                }}
                onInputCapture={(event) => {
                  // A checkbox picks its row, which Ctrl Z takes back: nothing is typed in it.
                  const { target } = event;
                  if (!(target instanceof HTMLInputElement) || target.type !== 'checkbox') {
                    edits.noteTyping();
                  }
                }}
                onKeyDown={(event) => {
                  const { currentTarget: formElement, target } = event;
                  afterIsian(event, () => {
                    appendWhere(formElement, target);
                  });
                }}
                // What takes the focus is brought out from under the column names and the bar, which a
                // browser does not do for what already lies inside the window.
                rootClassName={styles.sheet ?? ''}
                onFocus={(event) => {
                  event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
              >
                {/* Always here, so a window made shorter does not draw the isian anew. */}
                <ConfigProvider theme={isShort ? shortHeadTheme : {}}>
                  <div className={styles.head} data-aside={Aside === undefined ? undefined : true}>
                    <Header {...parts} />
                    {Aside !== undefined && <Aside {...parts} />}
                  </div>
                </ConfigProvider>
                <div className={framed.lane ? styles.area : styles.through}>
                  <div
                    ref={work}
                    id={workScrollerId}
                    className={styles.work}
                    data-lane={framed.lane ? true : undefined}
                  >
                    {pick !== undefined && <pick.Grid {...pickParts} />}
                    {gridColumns !== undefined && (
                      <LineGrid
                        columns={gridColumns}
                        shared={parts}
                        ids={edits.lineIds}
                        onRemove={removeLine}
                        actions={lineActions}
                        onEmptied={focusAddButton}
                        Note={Note}
                        lane={framed.lane === true}
                        more={moreGrid}
                        ownEnd={gridGoesOn}
                      />
                    )}
                    {Section !== undefined && (
                      <div className={styles.under} data-section>
                        <Section
                          {...parts}
                          isOpen={isSectionOpen}
                          onOpen={() => {
                            setSectionOpen(true);
                          }}
                        />
                      </div>
                    )}
                    {Totals !== undefined && (
                      <div className={styles.under}>
                        <Totals {...parts} />
                      </div>
                    )}
                  </div>
                  {/* What the lane says of a line is drawn over this, its height held by it. */}
                  {framed.lane === true && <div className={styles.lanePlace} aria-hidden />}
                </div>
                {(hasGrid || isWrong) && (
                  <div className={styles.strip}>
                    {pick !== undefined && (
                      <>
                        <pick.Strip {...pickParts} />
                        {editStatus(false)}
                      </>
                    )}
                    {gridColumns !== undefined && (
                      <>
                        <Button
                          ref={addButton}
                          type="link"
                          icon={<PlusIcon aria-hidden />}
                          onClick={inForm(appendLine)}
                        >
                          {text.addLine}
                        </Button>
                        {more !== undefined && (
                          <Button
                            ref={addMoreButton}
                            type="link"
                            icon={<PlusIcon aria-hidden />}
                            onClick={inForm(appendMore)}
                          >
                            {more.addLabel}
                          </Button>
                        )}
                        {SectionToggle !== undefined && (
                          <SectionToggle
                            {...parts}
                            isOpen={isSectionOpen}
                            onToggle={() => {
                              setSectionOpen((open) => !open);
                            }}
                          />
                        )}
                        <Typography.Text type="secondary">
                          {text.lineCount(edits.lineIds.length)}
                        </Typography.Text>
                        {editStatus(false)}
                        {more !== undefined && editStatus(true)}
                      </>
                    )}
                    <div className={styles.stripEnd}>
                      {isWrong ? (
                        <ErrorSteps
                          // Each refused save starts at the first again, where the focus goes.
                          key={form.formState.submitCount}
                          mistakes={mistakes}
                          onGo={goToMistake}
                        />
                      ) : (
                        <>
                          <div className={styles.lineHints}>
                            <KeyHints hints={shortcuts.lineHints} />
                          </div>
                          {/* Here, and not after what is said at the start, which grows and would
                            push it along. */}
                          <Button
                            type="link"
                            className={styles.shortcutsLink ?? ''}
                            onClick={openHelp}
                          >
                            {text.shortcutsLink}
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )}
                <DocumentBar
                  declaration={declaration}
                  parts={parts}
                  errorCount={mistakes.length}
                  submitCount={form.formState.submitCount}
                  isValid={isValid}
                  // A wrong isian that holds something is not one still to be filled in.
                  holdsWrong={fields.some((name) => {
                    const value: unknown = form.getValues(name);
                    const held = typeof value === 'string' ? value.trim() : value;
                    return get(form.formState.errors, name) !== undefined && Boolean(held);
                  })}
                  lacksLines={hasGrid && edits.lineIds.length === 0}
                  serverNamedAll={serverError instanceof ServerValidationError}
                  canSubmit={canSubmit}
                  refusedDraft={
                    submit.isError && !form.formState.isDirty ? saved?.draft_code : undefined
                  }
                  savedNote={
                    savedAt === undefined || form.formState.isDirty
                      ? undefined
                      : text.draftSaved(savedAt)
                  }
                  untouchedSinceReturn={
                    !form.formState.isDirty &&
                    saved?.trail.returned_at !== undefined &&
                    saved.trail.updated_at === saved.trail.returned_at
                  }
                  hints={<KeyHints hints={shortcuts.saveHints} />}
                  actions={actions}
                />
              </Form>
            </Unpicked>
          </CopyAbove.Provider>
        </HeldRefs.Provider>
      </FirstDrawing>
    </Page>
  );
}

interface DocumentBarProps<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
> {
  declaration: DocumentFormDeclaration<Document, Options, Values, Input>;
  parts: DocumentPartProps<Document, Options, Values>;
  errorCount: number;
  submitCount: number;
  /** Whether the schema holds nothing against what is filled in. */
  isValid: boolean;
  /** Some wrong isian is filled, with what the form cannot take. */
  holdsWrong: boolean;
  /** Whether a document made of lines has none. */
  lacksLines: boolean;
  /** The last save was refused by the server, which said what is wrong field by field. */
  serverNamedAll: boolean;
  canSubmit: boolean;
  /** The Draf the server kept but refused to submit, while nothing has been typed since. */
  refusedDraft: string | undefined;
  /** Whether the Draf stands as it was returned: nothing saved or typed since. */
  untouchedSinceReturn: boolean;
  /** That the Draf was saved, while nothing has changed since. */
  savedNote: string | undefined;
  hints: ReactNode;
  actions: (isReady: boolean) => ReactNode;
}

const useNothingAgainst = () => undefined;

/**
 * The bar of a document's form, with whether it is ready. Apart from the form, so what is worked
 * out from the lines on each keystroke draws no more than the bar again.
 */
function DocumentBar<
  Document extends CycleDocument,
  Options extends { currency: Currency },
  Values extends FieldValues,
  Input,
>({
  declaration,
  parts,
  errorCount,
  submitCount,
  isValid,
  holdsWrong,
  lacksLines,
  serverNamedAll,
  canSubmit,
  refusedDraft,
  untouchedSinceReturn,
  savedNote,
  hints,
  actions,
}: DocumentBarProps<Document, Options, Values, Input>) {
  const { Total } = declaration.framed;
  const { useStanding = useNothingAgainst } = declaration;
  const standing = useStanding(parts);
  const isReady =
    isValid &&
    errorCount === 0 &&
    !lacksLines &&
    standing?.blocks !== true &&
    refusedDraft === undefined;
  // Said only where Simpan would take the Draf as it stands.
  const lacking = isValid && errorCount === 0 ? standing?.lacking : undefined;
  // "Belum lengkap" alone says nothing the count of isian has not.
  const named = standing?.lacking
    ?.split('; ')
    .filter((part) => part !== text.incompleteLabel)
    .join('; ');
  // First what is still to be filled in, or that it is ready: the bar cuts the end of its line
  // where there is no room (#773).
  const readiness = isReady
    ? [canSubmit ? text.readyToSubmit : text.readyToSave]
    : !isValid
      ? [holdsWrong ? text.notSubmittable : text.incomplete]
      : lacking !== undefined
        ? [lacking]
        : standing?.said === undefined && refusedDraft === undefined
          ? [lacksLines ? text.noLines : text.notSubmittable]
          : [];
  // A warning said after something else on the first line would be cut there, so it has the line
  // under it.
  const warnsUnder =
    standing?.warns === true &&
    readiness.length > 0 &&
    savedNote === undefined &&
    (standing.notes?.length ?? 0) === 0;
  const said = [
    ...readiness,
    ...(untouchedSinceReturn ? [text.unchangedSinceReturn] : []),
    ...(standing?.said === undefined || warnsUnder ? [] : [standing.said]),
    ...(refusedDraft === undefined ? [] : [text.submitRefused(refusedDraft)]),
  ];
  // Said only where there is no warning, which the line under the first has no room beside. Once it
  // is saved there is no need to say that it can be.
  const draftNote =
    lacking === undefined || savedNote !== undefined ? undefined : [text.draftStillSaves];
  const warning = warnsUnder && standing.said !== undefined ? [standing.said] : undefined;
  const notes = (standing?.notes?.length ?? 0) > 0 ? standing?.notes : (warning ?? draftNote);
  // A server that refused has named all it lacks.
  const besideCount =
    canSubmit && !serverNamedAll && named !== undefined && named !== ''
      ? text.lackingToSubmit(named)
      : undefined;
  // The count of wrong isian takes the place of `said`, which holds the refusal otherwise. What
  // Ajukan still lacks has the line before a save said earlier.
  const saved =
    errorCount === 0
      ? savedNote
      : refusedDraft !== undefined
        ? text.submitRefused(refusedDraft)
        : besideCount === undefined
          ? savedNote
          : undefined;
  return (
    <FormBar
      errorCount={errorCount}
      submitCount={submitCount}
      total={<Total {...parts} />}
      standing={{ isReady, said, notes, besideCount }}
      saved={saved}
      hints={hints}
    >
      {actions(isReady)}
    </FormBar>
  );
}

const copyNothing = () => undefined;

/** Stands for the rows as a whole among the mistakes, which no field is. */
const wholeLines = 'lines';

/** What the fields of the form are called, as the label of each says it on the page. */
function labelsOf(names: readonly string[]): ReadonlyMap<string, string> {
  const labels = new Map<string, string>();
  for (const name of names) {
    const field = document.querySelector(`[data-field~="${name}"]`);
    // An isian named by no label on the page, such as a tax of a Uang Muka, names itself.
    const label =
      field?.querySelector('label')?.textContent ??
      field?.querySelector('[aria-label]')?.getAttribute('aria-label');
    if (label !== null && label !== undefined) {
      labels.set(name, label);
    }
  }
  return labels;
}

/**
 * What is wrong with a field, after the row it stands in, if it stands in one. Of one of the head,
 * which `label` calls, a message that does not say which is said after its name (#729).
 */
function whereWrong(
  name: string,
  message: string,
  label: string | undefined,
  more: { name: string; title: string } | undefined,
  lineName: ((index: number) => string) | undefined,
) {
  const [, rows, at] = /^(\w+)\.(\d+)\./.exec(name) ?? [];
  const row = Number(at) + 1;
  const said = message === messages.date.unreadable ? messages.date.unreadableApart : message;
  if (rows === 'lines') {
    return lineName === undefined
      ? text.errorOnLine(row, said)
      : text.errorOnNamedLine(lineName(row - 1), said);
  }
  if (rows === undefined) {
    return label === undefined || said.toLowerCase().includes(label.toLowerCase())
      ? text.errorInHeader(said)
      : text.errorInField(label, said);
  }
  // The rows of a `Section`, which have no number, say it all in their message.
  return rows === more?.name ? text.errorInRow(more.title, row, said) : asSentence(said);
}

/** What is said of the last thing done to the rows, by the numbers they have on the screen. */
function editSaid(
  edit: NonNullable<ReturnType<typeof useLineEdits>['last']>,
  more: { removed: (no: number) => string } | undefined,
): string {
  switch (edit.kind) {
    case 'removed':
      return (edit.isMore && more ? more.removed : text.lineRemoved)(edit.index + 1);
    case 'copied':
      return text.lineCopied(edit.index);
    case 'inserted':
      return text.lineInserted(edit.index + 1);
    case 'moved':
      return text.lineMoved(edit.from + 1, edit.to + 1);
    case 'cleared':
      return text.allUnpicked;
    case 'cell':
      return text.cellCopied(edit.index, edit.index + 1);
  }
}
