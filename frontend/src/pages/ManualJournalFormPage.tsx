import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Select, Tag, theme } from 'antd';
import { useWatch } from 'react-hook-form';

import { DateField, LineText, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { FormField } from '../components/FormField';
import { TextField } from '../components/TextField';
import { manualJournalFormApi } from '../hooks/useManualJournals';
import type {
  ManualJournal,
  ManualJournalFormOptions,
  ManualJournalInput,
} from '../lib/api/client';
import { linePath } from '../lib/documentForm';
import {
  type ManualJournalValues,
  emptyLine,
  journalSides,
  lineTotals,
  manualJournalFields,
  manualJournalInput,
  manualJournalSchema,
  manualJournalValues,
  newManualJournalValues,
} from '../lib/manualJournalForm';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { manualJournals } from '../lib/sourceDocuments';

const text = messages.manualJournals;
const { inLine } = messages.documentForm;
const editRoute = getRouteApi('/shell/finance/manual-journals/$manualJournalId/edit');

type PartProps = DocumentPartProps<ManualJournal, ManualJournalFormOptions, ManualJournalValues>;

function JournalHeader({ form, idPrefix }: PartProps) {
  const { token } = theme.useToken();
  return (
    <>
      <Flex gap={token.marginMD} wrap>
        <DateField
          control={form.control}
          idPrefix={idPrefix}
          name="journal_date"
          label={text.dateLabel}
          id="manual-journal-date"
        />
        <Flex vertical flex={1}>
          <TextField
            control={form.control}
            idPrefix={idPrefix}
            name="external_reference"
            label={text.referenceLabel}
          />
        </Flex>
      </Flex>
      <TextField
        control={form.control}
        idPrefix={idPrefix}
        name="description"
        label={text.descriptionLabel}
        multiline
      />
    </>
  );
}

function JournalLine({
  form,
  options,
  currency,
  idPrefix,
  index,
}: DocumentLineProps<ManualJournal, ManualJournalFormOptions, ManualJournalValues>) {
  const no = index + 1;
  const { control } = form;
  return (
    <>
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'account_id')}
        label={text.accountLabel}
        line={no}
        width={280}
        offered={options.accounts}
      />
      <FormField idPrefix={idPrefix} control={control} name={linePath(index, 'side')}>
        {(field) => (
          <Select
            aria-label={inLine(text.sideLabel, no)}
            style={{ width: 110 }}
            options={journalSides.map((side) => ({ value: side, label: text.side[side] }))}
            value={field.value}
            onChange={field.onChange}
          />
        )}
      </FormField>
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'amount')}
        label={text.amountLabel}
        line={no}
        width={180}
        format={(amount) => formatAmount(amount, currency.minor_unit)}
      />
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'cost_center_id')}
        label={text.costCenterLabel}
        line={no}
        width={220}
        offered={options.cost_centers}
        clearable
      />
      <LineText
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'memo')}
        label={text.memoLabel}
        line={no}
        width={220}
      />
    </>
  );
}

/** Total Debit, total Kredit and their difference, recomputed as the User types. */
function RunningTotals({ form, currency }: PartProps) {
  const { token } = theme.useToken();
  const lines = useWatch({ control: form.control, name: 'lines' });
  const { debit, credit, difference, heavier } = lineTotals(lines);
  const totals = [
    { id: 'manual-journal-total-debit', label: text.totalDebitLabel, amount: debit },
    { id: 'manual-journal-total-credit', label: text.totalCreditLabel, amount: credit },
    { id: 'manual-journal-difference', label: text.differenceLabel, amount: difference },
  ];
  return (
    <Flex
      justify="end"
      align="center"
      gap={token.marginLG}
      style={{ marginBottom: token.marginMD }}
    >
      {totals.map(({ id, label, amount }) => (
        <span key={id} style={{ whiteSpace: 'nowrap' }}>
          <span id={id}>{label}</span>:{' '}
          <output aria-labelledby={id}>{formatAmount(amount, currency.minor_unit)}</output>
        </span>
      ))}
      {heavier !== null ? (
        <Tag color="warning">{text.heavier(text.side[heavier])}</Tag>
      ) : debit === '0' ? (
        <Tag color="warning">{text.unbalanced}</Tag>
      ) : (
        <Tag color="success">{text.balanced}</Tag>
      )}
    </Flex>
  );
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
  resolver: (currency) => zodResolver(manualJournalSchema(currency)),
  defaults: (journal, day) =>
    journal === undefined ? newManualJournalValues(day) : manualJournalValues(journal),
  fields: manualJournalFields,
  toInput: manualJournalInput,
  emptyLine: () => emptyLine(),
  held: (journal) => journal.lines.flatMap((line) => [line.account, line.cost_center]),
  Header: JournalHeader,
  Line: JournalLine,
  Totals: RunningTotals,
};

export function NewManualJournalPage() {
  return <DocumentFormPage form={manualJournalForm} />;
}

export function EditManualJournalPage() {
  const { manualJournalId } = editRoute.useParams();
  return <DocumentFormPage form={manualJournalForm} id={manualJournalId} />;
}
