import { getRouteApi } from '@tanstack/react-router';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';

import { type AmountCellProps, amountLineColumns } from '../components/AmountLineColumns';
import { CheckboxField } from '../components/CheckboxField';
import { CopyNotice } from '../components/CopyNotice';
import { DateField, LineText } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TotalFigure } from '../components/DocumentTotals';
import { FilledDocumentForm } from '../components/FilledDocumentForm';
import { HeaderField, HeaderFields } from '../components/HeaderFields';
import type { LineColumn } from '../components/LineGrid';
import { RequirePermission } from '../components/RequirePermission';
import { TextField } from '../components/TextField';
import { manualJournalFormApi } from '../hooks/useManualJournals';
import { useSourceDocument } from '../hooks/useSourceDocument';
import type {
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalInput,
} from '../lib/api/client';
import { today } from '../lib/dates';
import { isBlankLine, isIncompleteAmountLine, linePath } from '../lib/documentForm';
import { lineNumbers } from '../lib/lineChecks';
import {
  type ManualJournalValues,
  emptyLine,
  lineTotals,
  manualJournalCopy,
  manualJournalFields,
  manualJournalInput,
  manualJournalSchema,
  manualJournalValues,
  newManualJournalValues,
} from '../lib/manualJournalForm';
import { messages } from '../lib/messages';
import { documentPermission, manualJournals } from '../lib/sourceDocuments';

const text = messages.manualJournals;
const newRoute = getRouteApi('/shell/finance/manual-journals/new');
const editRoute = getRouteApi('/shell/finance/manual-journals/$manualJournalId/edit');

type PartProps = DocumentPartProps<ManualJournal, ManualJournalFormOptions, ManualJournalValues>;

function JournalHeader({ form, idPrefix, saved }: PartProps) {
  return (
    <HeaderFields>
      <HeaderField>
        <DateField
          posts
          control={form.control}
          idPrefix={idPrefix}
          name="journal_date"
          label={text.dateLabel}
          id="manual-journal-date"
          required
        />
      </HeaderField>
      <HeaderField holds="name">
        <TextField
          control={form.control}
          idPrefix={idPrefix}
          name="description"
          label={text.descriptionLabel}
          multiline="folded"
          required
        />
      </HeaderField>
      <HeaderField holds="number">
        <TextField
          control={form.control}
          idPrefix={idPrefix}
          name="external_reference"
          label={text.referenceLabel}
        />
      </HeaderField>
      {/* A pembalikan is not itself reversed. */}
      {saved?.reverses === undefined && (
        <HeaderField holds="tick">
          <CheckboxField
            control={form.control}
            idPrefix={idPrefix}
            name="reverse_next_month"
            heading={text.reverseNextMonthHeading}
            label={text.reverseNextMonthLabel}
          />
        </HeaderField>
      )}
    </HeaderFields>
  );
}

const columns: readonly LineColumn<AmountCellProps<ManualJournalValues>>[] = [
  ...amountLineColumns<ManualJournalValues>(text),
  {
    key: 'memo',
    title: text.memoLabel,
    Cell: ({ form, idPrefix, index }) => (
      <LineText
        control={form.control}
        idPrefix={idPrefix}
        name={linePath(index, 'memo')}
        label={text.memoLabel}
        line={index + 1}
        width="100%"
      />
    ),
  },
];

/** Total Debit, total Kredit and their difference in the bar, recomputed as the User types. */
function JournalTotals({ form, currency }: PartProps) {
  const lines = useWatch({ control: form.control, name: 'lines' });
  const { debit, credit, difference } = lineTotals(lines);
  const provisional = lines.some(isIncompleteAmountLine);
  return (
    <TotalFigure
      before={[
        {
          id: 'manual-journal-total-debit',
          label: provisional ? text.provisionalTotalDebitLabel : text.totalDebitLabel,
          amount: debit,
        },
        {
          id: 'manual-journal-total-credit',
          label: provisional ? text.provisionalTotalCreditLabel : text.totalCreditLabel,
          amount: credit,
        },
      ]}
      id="manual-journal-difference"
      label={text.differenceLabel}
      amount={difference}
      minorUnit={currency.minor_unit}
    />
  );
}

/** What a Draf is saved without and Ajukan asks for, or nothing. */
function lacks({ description, lines }: ManualJournalValues): string {
  const incompleteAt = lineNumbers(lines, isIncompleteAmountLine);
  return [
    ...(description.trim() === '' ? [text.descriptionMissing] : []),
    ...(incompleteAt.length > 0 ? [messages.documentForm.incompleteLines(incompleteAt)] : []),
    ...(lines.every(isBlankLine) ? [messages.documentForm.noLines] : []),
  ].join('; ');
}

/** Whether the two sides come out equal, without which the journal cannot be submitted. */
function sides({ lines }: ManualJournalValues) {
  const { debit, heavier } = lineTotals(lines);
  if (heavier !== null) {
    return { said: text.heavier(text.side[heavier]), blocks: true, warns: true };
  }
  return debit === '0'
    ? { said: text.unbalanced, blocks: true }
    : { said: text.balanced, blocks: false };
}

function journalStanding(values: ManualJournalValues) {
  const lacking = lacks(values);
  const balance = sides(values);
  return lacking === '' ? balance : { ...balance, blocks: true, lacking };
}

const manualJournalForm: DocumentFormDeclaration<
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalValues,
  ManualJournalInput
> = {
  document: manualJournals,
  text,
  idPrefix: 'manual-journal',
  fetchOptions: manualJournalFormApi.fetchOptions,
  create: manualJournalFormApi.create,
  update: manualJournalFormApi.update,
  schema: (currency) => manualJournalSchema(currency),
  defaults: (journal, day) =>
    journal === undefined ? newManualJournalValues(day) : manualJournalValues(journal),
  fields: manualJournalFields,
  toInput: manualJournalInput,
  emptyLine: () => emptyLine(),
  held: (journal) => journal.lines.flatMap((line) => [line.account, line.cost_center]),
  focusFirstEmpty: ['journal_date', 'description'],
  useStanding: ({ form }) => useWatch({ control: form.control, compute: journalStanding }),
  dropsBlankLines: true,
  // A journal balances only with two lines.
  needsLine: { field: 'account_id', message: text.accountRequired, least: 2 },
  Header: JournalHeader,
  framed: { columns, Total: JournalTotals },
};

/** The form of a Jurnal Umum copied from another. */
function NewManualJournalCopy({ sourceId }: { sourceId: string }) {
  const source = useSourceDocument(manualJournals, sourceId);
  // The day of the copy, the same for the fields and for what is said about them.
  const [day] = useState(today);
  return (
    <FilledDocumentForm
      form={manualJournalForm}
      source={{ query: source, notFound: text.sourceNotFound, loadFailed: text.sourceLoadFailed }}
      fill={() => source.data}
      values={(journal, options) => manualJournalCopy(journal, options, day).values}
      filled
      notice={(journal, options) => {
        const { summary, changes, emptied } = manualJournalCopy(journal, options, day);
        return (
          <CopyNotice
            title={text.copiedFrom(journal.number ?? journal.draft_code)}
            summary={summary}
            changes={changes}
            emptiedTitle={text.copiedEmptied}
            emptied={emptied}
          />
        );
      }}
    />
  );
}

export function NewManualJournalPage() {
  const { copy_of } = newRoute.useSearch();
  return copy_of === undefined ? (
    <DocumentFormPage form={manualJournalForm} />
  ) : (
    // DocumentFormPage asks the same, but only after NewManualJournalCopy has read the journal.
    <RequirePermission permission={documentPermission(manualJournals, 'create')}>
      <NewManualJournalCopy key={copy_of} sourceId={copy_of} />
    </RequirePermission>
  );
}

export function EditManualJournalPage() {
  const { manualJournalId } = editRoute.useParams();
  return <DocumentFormPage form={manualJournalForm} id={manualJournalId} />;
}
