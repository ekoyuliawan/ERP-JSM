import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { Form, Input } from 'antd';
import { type ClipboardEvent, createContext, type ReactNode, useContext } from 'react';
import { type Control, type FieldPath, type FieldValues, useWatch } from 'react-hook-form';

import { useLastFound } from '../hooks/useLastFound';
import { useClosedPeriod } from '../hooks/useClosedPeriod';
import { InDateWidth, isPeriodRefusal, underDate } from '../lib/dateIsian';
import { type Ref, refChoices } from '../lib/documentForm';
import { InGrid } from '../lib/lineCells';
import { messages } from '../lib/messages';
import { parseAmount } from '../lib/money';
import { accountPopupWidth, lineChoicesWidth } from '../theme';
import { DateInput } from './DateInput';
import styles from './DocumentFormFields.module.css';
import { FoldedTextArea } from './FoldedTextArea';
import { FormField } from './FormField';
import { ReadValue } from './ReadValue';
import { SelectInput } from './SelectInput';

function nameOf(label: string, line: number | undefined): string {
  return line === undefined ? label : messages.documentForm.inLine(label, line);
}

/** The refs the Draf behind the fields holds, by id; none on a new document not yet saved. */
export const HeldRefs = createContext<Map<string, Ref>>(new Map());

/**
 * What a list looks like in a line grid: the column names it and is narrower than its options, and
 * the arrow says that the cell is one to choose in.
 */
export const gridList = {
  popupMatchSelectWidth: lineChoicesWidth,
  suffix: <CaretDownIcon size={12} aria-hidden />,
  classNames: { popup: { root: styles.lineChoices ?? '' } },
};

/** A choice drawn as a table, such as Barang/Jasa with what each was last billed at. */
export interface ChoiceTable {
  /** Wider than the narrow column it opens from. */
  width: number;
  columns: readonly { title: string; track: string; align?: 'end' }[];
  /** The cells of one choice, in the order of the columns; `label` is what the choice is found by. */
  cells: (id: string, label: ReactNode) => readonly ReactNode[];
  /** Under the choices: the keys that work there, and what else can be done. */
  footer: ReactNode;
}

/** What a Select draws to be that table: its column names above the choices, its foot under them. */
function tableProps({ width, columns, cells, footer }: ChoiceTable) {
  const template = columns.map(({ track }) => track).join(' ');
  const row = (contents: readonly ReactNode[], className: string | undefined) => (
    <div className={className} style={{ gridTemplateColumns: template }}>
      {contents.map((content, index) => (
        <span key={columns[index]?.title} data-align={columns[index]?.align}>
          {content}
        </span>
      ))}
    </div>
  );
  return {
    popupMatchSelectWidth: width,
    // With its column names and foot it still stands inside a window 650px high.
    listHeight: 224,
    optionRender: (option: { value?: string | number; label?: ReactNode }) =>
      row(cells(String(option.value), option.label), styles.choice),
    popupRender: (menu: ReactNode) => (
      <>
        {/* The names are for the eye: an option is read as its Barang/Jasa. */}
        <div aria-hidden>
          {row(
            columns.map(({ title }) => title),
            styles.choiceHead,
          )}
        </div>
        {menu}
        <div className={styles.choiceFoot}>{footer}</div>
      </>
    ),
  };
}

/**
 * What an empty field shows: its label, or in a cell that is wrong a word that says so. The cell's
 * message is read once it is focused.
 */
function emptyText(isLeftWrong: boolean, own: string | undefined, label: string) {
  return isLeftWrong ? messages.documentForm.wrongEmpty : (own ?? label);
}

interface DocumentFieldProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  name: Name;
  idPrefix: string;
  /** Names the input, and shows in it while it is empty. */
  label: string;
  /** The 1-based line the field belongs to, which its accessible name adds: "Akun baris 2". */
  line?: number;
  width: number | '100%';
  required?: boolean;
  /** For a header field: the input's id, which its visible label points to. */
  id?: string;
}

interface RefSelectProps<
  Values extends FieldValues,
  Name extends FieldPath<Values>,
> extends DocumentFieldProps<Values, Name> {
  offered: readonly Ref[];
  /** Shown while nothing is chosen; the label when left out. */
  placeholder?: string;
  /** Whether the field may be left empty, e.g. a line's Pusat Biaya. */
  clearable?: boolean;
  /** What the chosen one shows as in a line grid's narrow column; its code and name otherwise. */
  shows?: 'code' | 'name';
  /**
   * Whether one chosen and not yet saved stays shown too. Not for a choice the form works figures
   * out from, such as a Kode Pajak: they would leave out what the field still shows.
   */
  keepsChosen?: boolean;
  /** Draws the choices as a table. */
  table?: ChoiceTable;
  /**
   * For a master record chosen above the lines, such as a Rekening Kas/Bank or a Pelanggan, whose
   * code before its name can push the name out of sight: the isian shows the name of the chosen one,
   * its tooltip both, and its choices open wider than the isian (#720, #735).
   */
  nameOnceChosen?: boolean;
  /** Called with the id chosen, after the field takes it. */
  onChosen?: (id: string) => void;
}

/**
 * A choice of master record by id. The ref the Draf already holds stays shown after it is
 * deactivated, without being offered to any other field.
 */
export function RefSelect<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
  id,
  offered,
  placeholder,
  clearable = false,
  required = false,
  shows,
  keepsChosen = false,
  table,
  nameOnceChosen = false,
  onChosen,
}: RefSelectProps<Values, Name>) {
  const saved = useContext(HeldRefs);
  const inGrid = useContext(InGrid);
  const shownAs = inGrid ? shows : nameOnceChosen ? 'name' : undefined;
  const value = String(useWatch({ control, name }));
  const last = useLastFound(value, offered.find((ref) => ref.id === value) ?? saved.get(value));
  const held = keepsChosen && last !== undefined ? new Map(saved).set(last.id, last) : saved;
  return (
    <FormField
      control={control}
      name={name}
      idPrefix={idPrefix}
      required={required}
      onCopied={onChosen}
      {...(id === undefined ? {} : { id, label })}
    >
      {(field, describedBy, isLeftWrong) => (
        <SelectInput
          ref={field.ref}
          {...(id === undefined ? {} : { id })}
          aria-label={nameOf(label, line)}
          placeholder={placeholder ?? label}
          isWrong={isLeftWrong}
          style={{ width }}
          {...(nameOnceChosen && { popupMatchSelectWidth: accountPopupWidth })}
          {...(inGrid && gridList)}
          {...(table !== undefined && tableProps(table))}
          {...(shownAs !== undefined && {
            // Text, not an element: AntD reads the chosen one out, and would read its id instead.
            // Its tooltip then says the whole option, which the narrow isian may cut.
            labelRender: ({ value }) =>
              (offered.find((ref) => ref.id === value) ?? held.get(String(value)))?.[shownAs] ??
              messages.unknownChoice,
          })}
          allowClear={clearable}
          showSearch={{ optionFilterProp: 'label' }}
          options={refChoices(offered, held, field.value)}
          value={field.value === '' ? undefined : field.value}
          onChange={(value?: string) => {
            field.onChange(value ?? '');
            onChosen?.(value ?? '');
          }}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

interface ChoiceSelectProps<
  Values extends FieldValues,
  Name extends FieldPath<Values>,
> extends DocumentFieldProps<Values, Name> {
  options: readonly { value: string; label: string }[];
  /** Whether the field may be left empty, e.g. who bears a fee there is none of. */
  clearable?: boolean;
}

/** A choice among a fixed few, such as a line's Sisi. */
export function ChoiceSelect<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
  id,
  options,
  clearable = false,
  required = false,
}: ChoiceSelectProps<Values, Name>) {
  const inGrid = useContext(InGrid);
  return (
    <FormField
      control={control}
      name={name}
      idPrefix={idPrefix}
      required={required}
      {...(id === undefined ? {} : { id, label })}
    >
      {(field, describedBy, isLeftWrong) => (
        <SelectInput
          ref={field.ref}
          {...(id === undefined ? {} : { id })}
          aria-label={nameOf(label, line)}
          placeholder={label}
          isWrong={isLeftWrong}
          style={{ width }}
          {...(inGrid && gridList)}
          allowClear={clearable}
          options={[...options]}
          value={field.value === '' ? undefined : field.value}
          onChange={(value?: string) => {
            field.onChange(value ?? '');
          }}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

interface NumberInputProps<
  Values extends FieldValues,
  Name extends FieldPath<Values>,
> extends DocumentFieldProps<Values, Name> {
  /** How a typed number shows once the field is left, e.g. formatAmount at the minor unit. */
  format: (decimal: string) => string;
  /** Shows in the input while it is empty; the label when left out. */
  placeholder?: string;
  /** Called when the User changes what it holds, not when the form fills it in. */
  onTyped?: () => void;
  /** Called each time the isian is left, once what it holds is laid out. */
  onLeft?: () => void;
}

/** A number typed in id-ID form and shown back formatted once left: "1500000,5" → "1.500.000,50". */
export function NumberInput<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
  id,
  required = false,
  format,
  placeholder,
  onTyped,
  onLeft,
}: NumberInputProps<Values, Name>) {
  const inGrid = useContext(InGrid);
  return (
    <FormField
      control={control}
      name={name}
      idPrefix={idPrefix}
      required={required}
      onCopied={onTyped}
      {...(id === undefined ? {} : { id, label })}
    >
      {(field, describedBy, isLeftWrong) => (
        <Input
          ref={field.ref}
          {...(id === undefined ? {} : { id })}
          aria-label={nameOf(label, line)}
          placeholder={emptyText(isLeftWrong, placeholder, label)}
          // A line grid's column may cut it; this says it whole.
          {...(inGrid && { title: field.value })}
          style={{ width, textAlign: 'right' }}
          inputMode="decimal"
          value={field.value}
          onChange={(event) => {
            field.onChange(event);
            onTyped?.();
          }}
          onBlur={() => {
            const number = parseAmount(field.value);
            if (number !== null) {
              field.onChange(format(number));
            }
            field.onBlur();
            onLeft?.();
          }}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

interface DateFieldProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  name: Name;
  idPrefix: string;
  label: string;
  id: string;
  required?: boolean;
  /** What is said under the input beside its error. */
  extra?: ReactNode;
  /** Called with the date the User accepted, after the field takes it. */
  onChanged?: (date: string) => void;
  /** The date its Entri Jurnal is posted on, which a closed Periode Fiskal refuses. */
  posts?: boolean;
}

/** A header date of a document, e.g. its tanggal faktur. */
export function DateField<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  id,
  required = false,
  extra,
  onChanged,
  posts = false,
}: DateFieldProps<Values, Name>) {
  const isNarrow = useContext(InDateWidth);
  const closed = useClosedPeriod();
  return (
    <FormField
      control={control}
      name={name}
      idPrefix={idPrefix}
      label={label}
      id={id}
      required={required}
      extra={extra}
      says={(message, value) =>
        // The server's sentence names the date again, on three lines under a date.
        (posts && isPeriodRefusal(message) ? closed(value) : undefined) ??
        (isNarrow ? underDate(message) : message)
      }
      warns={posts ? closed : undefined}
    >
      {(field, describedBy) => (
        <DateInput
          ref={field.ref}
          id={id}
          style={{ width: '100%' }}
          value={field.value}
          onChange={(date) => {
            field.onChange(date);
            onChanged?.(date);
          }}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

interface ReadFieldProps {
  id: string;
  label: string;
  /** What describes the value to a screen reader; on the screen, what stands beside it does. */
  note?: string | undefined;
  children: ReactNode;
}

/** A header value the User reads and cannot type, e.g. the jatuh tempo its Termin settles. */
export function ReadField({ id, label, note, children }: ReadFieldProps) {
  const noteId = `${id}-note`;
  return (
    <Form.Item label={label} htmlFor={id}>
      <ReadValue
        id={id}
        {...(styles.read !== undefined && { className: styles.read })}
        {...(note !== undefined && { 'aria-describedby': noteId })}
      >
        {children}
      </ReadValue>
      {note !== undefined && (
        <span id={noteId} hidden>
          {note}
        </span>
      )}
    </Form.Item>
  );
}

/** A line's own date, e.g. the tanggal faktur lama. */
export function LineDate<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
  required = false,
}: DocumentFieldProps<Values, Name>) {
  const inGrid = useContext(InGrid);
  return (
    <FormField control={control} name={name} idPrefix={idPrefix} required={required}>
      {(field, describedBy, isLeftWrong) => (
        <DateInput
          ref={field.ref}
          aria-label={nameOf(label, line)}
          placeholder={emptyText(isLeftWrong, undefined, label)}
          // The column names it, and is too narrow for a mark beside the value.
          {...(inGrid && { suffix: null })}
          style={{ width }}
          value={field.value}
          onChange={field.onChange}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

/**
 * A paste of several lines goes in as one, through the browser's own editing command: Ctrl Z takes
 * that back, while a value set from script empties what it can undo.
 */
function pasteAsOneLine(event: ClipboardEvent<HTMLTextAreaElement>): void {
  const pasted = event.clipboardData.getData('text/plain');
  // Where there is no such command, the paste goes its own way and joinLines mends it.
  if (/[\r\n]/.test(pasted) && 'execCommand' in document) {
    event.preventDefault();
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- nothing else keeps the undo
    document.execCommand('insertText', false, pasted.replace(/[\r\n]+/g, ' '));
  }
}

/** Turns the line breaks a drop brought into spaces, where they are: the caret stays put. */
function joinLines(input: HTMLTextAreaElement): void {
  if (/[\r\n]/.test(input.value)) {
    const { selectionStart, selectionEnd } = input;
    input.value = input.value.replace(/[\r\n]/g, ' ');
    input.setSelectionRange(selectionStart, selectionEnd);
  }
}

/**
 * A line's own text, e.g. its memo or description: one line of text, cut short where its column
 * ends until it is typed in. Enter goes on to the next isian.
 */
export function LineText<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
  required = false,
}: DocumentFieldProps<Values, Name>) {
  return (
    <FormField control={control} name={name} idPrefix={idPrefix} required={required}>
      {(field, describedBy, isLeftWrong) => (
        <FoldedTextArea
          ref={field.ref}
          aria-label={nameOf(label, line)}
          placeholder={emptyText(isLeftWrong, undefined, label)}
          style={{ width }}
          // One the server holds with line breaks in it shows as one line too.
          value={field.value.replace(/[\r\n]+/g, ' ')}
          onPaste={pasteAsOneLine}
          // Ahead of onChange, which AntD hands a copy of the textarea: a change there would not
          // reach the one on screen.
          onInput={(event) => {
            joinLines(event.currentTarget);
          }}
          onChange={field.onChange}
          // Also Shift+Enter, which the form leaves to a text of several lines.
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
            }
          }}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}
