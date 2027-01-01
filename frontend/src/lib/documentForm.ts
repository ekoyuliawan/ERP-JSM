import type { Control, FieldValues, Path, PathValue, UseFormReturn } from 'react-hook-form';
import { z } from 'zod';

import type { Currency, JournalSide } from './api/client';
import { documentLimits } from './documentLimits';
import { messages } from './messages';
import { decimalPlaces, isPositive, parseAmount } from './money';

const text = messages.documentForm;

/**
 * Puts on a field a value the form worked out rather than one the User typed. A message already on
 * the field, such as "wajib diisi", is checked again against the value, as is every field filled
 * after a save was tried; a field not yet complained about is not complained about now. A value it
 * already holds changes nothing, so what the server said of it stays.
 */
export function fillValue<Values extends FieldValues, Name extends Path<Values>>(
  { getValues, setValue, getFieldState, formState }: UseFormReturn<Values>,
  name: Name,
  value: PathValue<Values, Name>,
): void {
  setValue(name, value, {
    shouldDirty: true,
    shouldValidate:
      getValues(name) !== value && (formState.isSubmitted || getFieldState(name).invalid),
  });
}

/**
 * Empties lines that no longer belong, such as another Pelanggan's invoices, with the messages on
 * them: a line added later is not the one that was complained about.
 */
export function emptyLines<Values extends LinedValues>({
  setValue,
  clearErrors,
}: UseFormReturn<Values>): void {
  // Every LinedValues has `lines`, which the type of a path does not say of a type parameter.
  const lines = 'lines' as Path<Values>;
  setValue(lines, [] as PathValue<Values, Path<Values>>, { shouldDirty: true });
  clearErrors(lines);
}

/** The form values of every document with lines, whatever else it holds. */
export interface LinedValues extends FieldValues {
  lines: object[];
}

/** The lines a form holds, none on a form without them. */
export function linesOf(values: FieldValues): object[] {
  return (values as Partial<LinedValues>).lines ?? [];
}

/** The path of a field of the line at `index` (0 for line 1) in any form's values. */
export function lineFieldPath<Values extends FieldValues>(
  index: number,
  field: string,
): Path<Values> {
  return `lines.${String(index)}.${field}` as Path<Values>;
}

/**
 * The control of a document's form, seen as only its lines, so the module can add and remove
 * them. Control is invariant in its values, but the module only appends a document's own empty
 * line and removes lines by index.
 */
export function linesControl<Values extends FieldValues>(
  control: Control<Values>,
): Control<LinedValues> {
  return control as unknown as Control<LinedValues>;
}

/**
 * The name of a form's other rows, typed as `lines` is, so the module can add and remove them on
 * the control of linesControl.
 */
export function rowsName(name: string): 'lines' {
  return name as 'lines';
}

/**
 * A copy of what line `index` of the rows `name` of a form's values holds, to put it back after it
 * is removed.
 */
export function lineCopy(values: FieldValues, name: string, index: number): object {
  const rows = (values as Record<string, object[] | undefined>)[name];
  return structuredClone(rows?.[index] ?? {});
}

/** The Sisi a line of a document may take. */
export const journalSides = ['DEBIT', 'CREDIT'] as const satisfies readonly JournalSide[];

/** What the shared fields of an amount line hold, whatever else its document's lines do. */
export interface AmountLineValues {
  account_id: string;
  side: JournalSide;
  amount: string;
  cost_center_id: string;
}

/** The form of a document whose lines are amount lines. */
export interface AmountLinedValues extends FieldValues {
  lines: AmountLineValues[];
}

/**
 * The control of a document's form, seen as only the fields every amount line shares, so one
 * component can draw them. Like linesControl, it only reads and writes those fields by path.
 */
export function amountLinesControl<Values extends AmountLinedValues>(
  control: Control<Values>,
): Control<AmountLinedValues> {
  return control as unknown as Control<AmountLinedValues>;
}

/** The form of an opening balance: its date, its note, and a line of typed texts per old document. */
export interface OpeningValues extends FieldValues {
  document_date: string;
  notes: string;
  lines: Record<string, string>[];
}

/** The control of such a form, seen as only those fields, as amountLinesControl does. */
export function openingControl<Values extends FieldValues>(
  control: Control<Values>,
): Control<OpeningValues> {
  return control as unknown as Control<OpeningValues>;
}

/** A line that sells or buys a quantity at a price: what every such document's line holds. */
export interface PricedLineValues {
  description: string;
  quantity: string;
  unit_price: string;
  tax_code_id: string;
  cost_center_id: string;
}

/** The form of a document whose lines are priced lines. */
export interface PricedLinedValues extends FieldValues {
  lines: PricedLineValues[];
}

/** The control of such a form, seen as only those fields, as amountLinesControl does. */
export function pricedLinesControl<Values extends PricedLinedValues>(
  control: Control<Values>,
): Control<PricedLinedValues> {
  return control as unknown as Control<PricedLinedValues>;
}

/** Quantities and unit prices are Decimal4. */
const maxLineDecimals = 4;

/** What a priced line's own messages say of its fields. */
export interface PricedLineMessages {
  descriptionRequired: string;
  quantityRequired: string;
  quantityInvalid: string;
  quantityPositive: string;
  priceRequired: string;
  priceInvalid: string;
  tooManyDecimals: (max: number) => string;
}

/**
 * The draft rules of those fields, for a document's line schema to spread into its own. A `partial`
 * line may leave its Deskripsi, Kuantitas, and Harga satuan empty: the Draf is saved incomplete, and
 * Ajukan says what is missing. What is filled in is held to the same rules.
 */
export function pricedLineRules(text: PricedLineMessages, { partial = false } = {}) {
  const decimalText = (messagesFor: { required: string; invalid: string }, positive: boolean) =>
    z.string().superRefine((value, ctx) => {
      const parsed = parseAmount(value);
      if (partial && value.trim() === '') {
        return;
      }
      if (parsed === null) {
        ctx.addIssue({
          code: 'custom',
          message: value.trim() === '' ? messagesFor.required : messagesFor.invalid,
        });
      } else if (positive && !isPositive(parsed)) {
        ctx.addIssue({ code: 'custom', message: text.quantityPositive });
      } else if (decimalPlaces(parsed) > maxLineDecimals) {
        ctx.addIssue({ code: 'custom', message: text.tooManyDecimals(maxLineDecimals) });
      }
    });
  return {
    description: partial ? documentText('long') : documentText('long', text.descriptionRequired),
    quantity: decimalText({ required: text.quantityRequired, invalid: text.quantityInvalid }, true),
    unit_price: decimalText({ required: text.priceRequired, invalid: text.priceInvalid }, false),
    tax_code_id: z.string(),
    cost_center_id: z.string(),
  };
}

/** What a new line holds before the User fills it in, which does not make it filled in. */
const presetFields = new Set(['side', 'tax_basis']);

/** Whether nothing at all is filled in on a line, which a Draf does not keep. */
export function isBlankLine(line: object): boolean {
  // A tax left to the computation is null, and PPN is creditable until the User says otherwise.
  return Object.entries(line).every(
    ([field, value]) =>
      presetFields.has(field) ||
      value === null ||
      value === true ||
      (typeof value === 'string' && value.trim() === ''),
  );
}

/** Whether a line that is filled in still lacks one of the fields it needs to be submitted. */
export function isIncompleteLine<Field extends string>(
  line: Readonly<Record<Field, string>>,
  required: readonly Field[],
): boolean {
  return !isBlankLine(line) && required.some((field) => line[field].trim() === '');
}

/** Whether an amount line has all it needs to be counted: its Akun and a readable Nominal. */
export function isCompleteAmountLine({ account_id, amount }: AmountLineValues): boolean {
  return account_id !== '' && parseAmount(amount) !== null;
}

/** Whether a filled-in amount line still lacks its Akun or its Nominal. */
export function isIncompleteAmountLine(line: AmountLineValues): boolean {
  return !isBlankLine(line) && (line.account_id === '' || line.amount.trim() === '');
}

/**
 * What the request says of the filled-in amount lines of values that passed the schema: amounts
 * become exact decimal strings, what is not filled in is left out, and so is a line with nothing
 * on it. `own` adds what only its document's lines hold.
 */
export function amountLineInputs<Line extends AmountLineValues, Own extends object>(
  lines: readonly Line[],
  own: (line: Line) => Own,
) {
  return lines
    .filter((line) => !isBlankLine(line))
    .map((line) => ({
      ...(line.account_id === '' ? {} : { account_id: line.account_id }),
      side: line.side,
      ...(line.amount.trim() === '' ? {} : { amount: parseAmount(line.amount) ?? line.amount }),
      ...(line.cost_center_id === '' ? {} : { cost_center_id: line.cost_center_id }),
      ...own(line),
    }));
}

/** The header of a document that moves money, whatever else it holds. */
export interface MoneyHeaderValues extends FieldValues {
  document_date: string;
  reference: string;
  notes: string;
}

/** The control of such a form, seen as only those fields, as amountLinesControl does for lines. */
export function moneyHeaderControl<Values extends MoneyHeaderValues>(
  control: Control<Values>,
): Control<MoneyHeaderValues> {
  return control as unknown as Control<MoneyHeaderValues>;
}

/** A document whose total is the one Nominal typed, with no lines to add up. */
export interface NominalValues extends FieldValues {
  amount: string;
}

/** The control of such a form, seen as only that field. */
export function nominalControl<Values extends NominalValues>(
  control: Control<Values>,
): Control<NominalValues> {
  return control as unknown as Control<NominalValues>;
}

/** The messages a line amount is refused with. */
export interface AmountText {
  amountRequired: string;
  amountInvalid: string;
  amountPositive: string;
  amountDecimals: (decimals: number, currency: string) => string;
}

/** An amount typed in id-ID form, held to the currency's decimals. It has no sign to type. */
export function typedAmount(
  { code, minor_unit }: Currency,
  amountText: Pick<AmountText, 'amountDecimals'>,
  messagesFor: { required: string; invalid: string },
) {
  return z.string().superRefine((value, ctx) => {
    const parsed = parseAmount(value);
    if (parsed === null) {
      ctx.addIssue({
        code: 'custom',
        message: value.trim() === '' ? messagesFor.required : messagesFor.invalid,
      });
    } else if (decimalPlaces(parsed) > minor_unit) {
      ctx.addIssue({ code: 'custom', message: amountText.amountDecimals(minor_unit, code) });
    }
  });
}

/**
 * A line amount typed in id-ID form: more than 0, with no more decimals than the currency has. A
 * `partial` one may be left empty, as on a Draf saved incomplete.
 */
export function positiveAmount(
  { code, minor_unit }: Currency,
  amountText: AmountText,
  { partial = false } = {},
) {
  return z.string().superRefine((value, ctx) => {
    if (partial && value.trim() === '') {
      return;
    }
    const parsed = parseAmount(value);
    if (parsed === null) {
      ctx.addIssue({
        code: 'custom',
        message: value.trim() === '' ? amountText.amountRequired : amountText.amountInvalid,
      });
    } else if (!isPositive(parsed)) {
      ctx.addIssue({ code: 'custom', message: amountText.amountPositive });
    } else if (decimalPlaces(parsed) > minor_unit) {
      ctx.addIssue({ code: 'custom', message: amountText.amountDecimals(minor_unit, code) });
    }
  });
}

/** A text of a document or master, held to the server's limit: long (500) or short (100). */
export function documentText(length: 'long' | 'short', required?: string) {
  const max = length === 'long' ? documentLimits.longText : documentLimits.shortText;
  const trimmed = z.string().trim();
  return (required === undefined ? trimmed : trimmed.min(1, { error: required })).max(max, {
    error: text.tooLong(max),
  });
}

/** The lines of a document, no more than the server takes. */
export function documentLines<Line extends z.ZodType>(line: Line) {
  return z
    .array(line)
    .max(documentLimits.lines, { error: text.tooManyLines(documentLimits.lines) });
}

export type LinePath<Field extends string> = `lines.${number}.${Field}`;

/** The form path of one line field, e.g. linePath(2, 'amount') is "lines.2.amount". */
export function linePath<Field extends string>(index: number, field: Field): LinePath<Field> {
  // String(index) of an integer index is what the template type stands for.
  return `lines.${String(index)}.${field}` as LinePath<Field>;
}

/** The form path of a whole line, e.g. lineAt(2) is "lines.2". */
export function lineAt(index: number): `lines.${number}` {
  // String(index) of an integer index is what the template type stands for.
  return `lines.${String(index)}` as `lines.${number}`;
}

/**
 * Every field a form with `lineCount` lines shows a server error on. The server names a line
 * field by its 0-based index ("lines.2.amount"), the same path react-hook-form uses. An error on
 * `lines` as a whole has no field of its own and shows above the form.
 */
export function documentFields<Header extends string, Field extends string>(
  header: readonly Header[],
  lineFields: readonly Field[],
  lineCount: number,
): (Header | LinePath<Field>)[] {
  const lines = Array.from({ length: lineCount }, (_, i) =>
    lineFields.map((field) => linePath(i, field)),
  ).flat();
  return [...header, ...lines];
}

/** A master record a document refers to by id, as the API shows it. */
export interface Ref {
  id: string;
  code: string;
  name: string;
}

/** The refs a document holds, by id, so its form can still show those no longer offered. */
export function heldRefs(refs: readonly (Ref | undefined)[]): Map<string, Ref> {
  return new Map(refs.flatMap((ref) => (ref === undefined ? [] : [[ref.id, ref]])));
}

/**
 * The choices of a ref field: what may be chosen now, plus the ref the field already holds when
 * that is no longer offered (since deactivated), so a Draf shows it without letting another field
 * pick it.
 */
export function refChoices(offered: readonly Ref[], held: Map<string, Ref>, value: string) {
  const kept = held.get(value);
  const refs =
    kept === undefined || offered.some(({ id }) => id === value) ? offered : [...offered, kept];
  return refs.map(({ id, code, name }) => ({ value: id, label: text.refLabel(code, name) }));
}
