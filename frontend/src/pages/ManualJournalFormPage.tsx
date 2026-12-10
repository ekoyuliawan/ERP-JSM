import { zodResolver } from '@hookform/resolvers/zod';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import { Button, Card, Flex, Form, Input, Select, Spin, Tag, theme } from 'antd';
import { useState, type ReactNode } from 'react';
import {
  type Control,
  Controller,
  type FieldPath,
  useFieldArray,
  useForm,
  useWatch,
} from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { ManualJournalUnavailable } from '../components/ManualJournalUnavailable';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { TextField } from '../components/TextField';
import { useMe } from '../hooks/useAuth';
import {
  useCreateManualJournal,
  useSubmitManualJournal,
  useManualJournal,
  useManualJournalFormOptions,
  useUpdateManualJournal,
} from '../hooks/useManualJournals';
import type {
  AccountRef,
  CostCenterRef,
  ManualJournal,
  ManualJournalFormOptions,
} from '../lib/api/client';
import { NotFoundError, PermissionDeniedError } from '../lib/api/errors';
import {
  type ManualJournalValues,
  emptyLine,
  journalSides,
  linePath,
  lineTotals,
  manualJournalFields,
  manualJournalInput,
  manualJournalSchema,
  manualJournalValues,
  newManualJournalValues,
  today,
} from '../lib/manualJournalForm';
import { messages } from '../lib/messages';
import { formatAmount, parseAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.manualJournals;
const editRoute = getRouteApi('/shell/finance/manual-journals/$manualJournalId/edit');

export function NewManualJournalPage() {
  return (
    <RequirePermission permission="manual_journal.create">
      <NewManualJournalContent />
    </RequirePermission>
  );
}

function NewManualJournalContent() {
  const options = useManualJournalFormOptions();
  if (options.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (options.isError) {
    return <ManualJournalUnavailable message={text.optionsFailed} />;
  }
  if (options.data === undefined) {
    return <Loading />;
  }
  return <ManualJournalForm options={options.data} />;
}

export function EditManualJournalPage() {
  return (
    <RequirePermission permission="manual_journal.create">
      <EditManualJournalContent />
    </RequirePermission>
  );
}

function EditManualJournalContent() {
  const { manualJournalId } = editRoute.useParams();
  const journal = useManualJournal(manualJournalId);
  const options = useManualJournalFormOptions();

  if (
    journal.error instanceof PermissionDeniedError ||
    options.error instanceof PermissionDeniedError
  ) {
    return <Forbidden />;
  }
  if (journal.isError) {
    return (
      <ManualJournalUnavailable
        message={journal.error instanceof NotFoundError ? text.notFound : text.loadFailed}
      />
    );
  }
  if (options.isError) {
    return <ManualJournalUnavailable message={text.optionsFailed} />;
  }
  if (journal.data === undefined || options.data === undefined) {
    return <Loading />;
  }
  if (journal.data.status !== 'DRAFT') {
    return <ManualJournalUnavailable message={text.notDraft} />;
  }
  // Keyed by id only: a reload after a conflict must not wipe what the User typed.
  return <ManualJournalForm key={journal.data.id} options={options.data} journal={journal.data} />;
}

function Loading() {
  return (
    <Flex justify="center">
      <Spin />
    </Flex>
  );
}

type Ref = AccountRef | CostCenterRef;

/**
 * The choices for one line: what may be chosen now, plus the ref the line already holds when
 * that is no longer offered (since deactivated), so an edit shows it without letting another
 * line pick it.
 */
function lineOptions(offered: Ref[], held: Map<string, Ref>, value: string) {
  const kept = held.get(value);
  const refs =
    kept === undefined || offered.some(({ id }) => id === value) ? offered : [...offered, kept];
  return refs.map(({ id, code, name }) => ({ value: id, label: text.refLabel(code, name) }));
}

function heldRefs(refs: (Ref | undefined)[]): Map<string, Ref> {
  return new Map(refs.flatMap((ref) => (ref === undefined ? [] : [[ref.id, ref]])));
}

interface ManualJournalFormProps {
  options: ManualJournalFormOptions;
  /** The draft being edited; a new draft when left out. */
  journal?: ManualJournal;
}

function ManualJournalForm({ options, journal }: ManualJournalFormProps) {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const me = useMe();
  const create = useCreateManualJournal();
  const update = useUpdateManualJournal();
  const submit = useSubmitManualJournal();
  // The journal as this form last saved it: the draft opened for editing, or the one its first
  // save created, so saving again updates it. Its version is the one this edit started from,
  // even after the journal reloads, so a change saved by someone else meanwhile is reported as
  // a conflict instead of being overwritten.
  const [saved, setSaved] = useState(
    journal === undefined ? undefined : { id: journal.id, version: journal.version },
  );
  const save = saved === undefined ? create : update;
  const busy = save.isPending || submit.isPending;
  const canSubmit = me.data !== undefined && can(me.data, 'manual_journal.submit');
  const currency = journal?.currency ?? options.currency;
  const { control, handleSubmit, setError } = useForm<ManualJournalValues>({
    resolver: zodResolver(manualJournalSchema(currency)),
    mode: 'onTouched',
    defaultValues:
      journal === undefined ? newManualJournalValues(today()) : manualJournalValues(journal),
  });
  const lines = useFieldArray({ control, name: 'lines' });
  const heldAccounts = heldRefs(journal?.lines.map((line) => line.account) ?? []);
  const heldCostCenters = heldRefs(journal?.lines.map((line) => line.cost_center) ?? []);
  const title = journal === undefined ? text.newTitle : text.editTitle(journal.draft_code);
  const fields = manualJournalFields(lines.fields.length);

  // Saves the draft and, when asked, submits it too. A journal the Posting Engine rejects stays
  // a saved draft here, each rule it breaks shown on the field or line it names.
  const persist = (andSubmit: boolean) =>
    handleSubmit(async (values) => {
      const body = manualJournalInput(values);
      submit.reset();
      try {
        let current =
          saved === undefined
            ? await create.mutateAsync(body)
            : await update.mutateAsync({ ...saved, body });
        setSaved({ id: current.id, version: current.version });
        if (andSubmit) {
          current = await submit.mutateAsync({ id: current.id, version: current.version });
        }
        await navigate({
          to: '/finance/manual-journals/$manualJournalId',
          params: { manualJournalId: current.id },
        });
      } catch (error) {
        placeServerErrors(error, fields, setError);
      }
    });

  return (
    <Card title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{title}</h1>}>
      <SaveErrors
        error={submit.error ?? save.error}
        fields={fields}
        conflictMessage={text.conflict}
        failedMessage={submit.error === null ? text.saveFailed : text.submitFailed}
      />
      <Form layout="vertical" aria-label={title} onFinish={() => void persist(false)()} noValidate>
        <Flex gap={token.marginMD} wrap>
          <FormField
            control={control}
            name="journal_date"
            label={text.dateLabel}
            id="manual-journal-date"
          >
            {(field, describedBy) => (
              <Input
                id="manual-journal-date"
                type="date"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                {...describedBy}
              />
            )}
          </FormField>
          <Flex vertical flex={1}>
            <TextField
              control={control}
              idPrefix="manual-journal"
              name="external_reference"
              label={text.referenceLabel}
            />
          </Flex>
        </Flex>
        <TextField
          control={control}
          idPrefix="manual-journal"
          name="description"
          label={text.descriptionLabel}
          multiline
        />
        <h2 style={{ fontSize: token.fontSizeHeading5 }}>{text.linesTitle}</h2>
        {lines.fields.map((line, index) => {
          const no = index + 1;
          return (
            <Flex
              key={line.id}
              gap={token.marginSM}
              align="start"
              wrap
              style={{
                borderBottom: `1px solid ${token.colorBorderSecondary}`,
                marginBottom: token.marginSM,
              }}
            >
              <span style={{ lineHeight: `${String(token.controlHeight)}px`, minWidth: 24 }}>
                {no}.
              </span>
              <FormField control={control} name={linePath(index, 'account_id')}>
                {(field, describedBy) => (
                  <Select
                    aria-label={text.inLine(text.accountLabel, no)}
                    placeholder={text.accountLabel}
                    style={{ width: 280 }}
                    showSearch={{ optionFilterProp: 'label' }}
                    options={lineOptions(options.accounts, heldAccounts, field.value)}
                    value={field.value === '' ? undefined : field.value}
                    onChange={(value?: string) => {
                      field.onChange(value ?? '');
                    }}
                    onBlur={field.onBlur}
                    {...describedBy}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'side')}>
                {(field) => (
                  <Select
                    aria-label={text.inLine(text.sideLabel, no)}
                    style={{ width: 110 }}
                    options={journalSides.map((side) => ({
                      value: side,
                      label: text.side[side],
                    }))}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'amount')}>
                {(field, describedBy) => (
                  <Input
                    aria-label={text.inLine(text.amountLabel, no)}
                    placeholder={text.amountLabel}
                    style={{ width: 180, textAlign: 'right' }}
                    inputMode="decimal"
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={() => {
                      // Shown back in id-ID form once typed, e.g. "1500000,5" → "1.500.000,50".
                      const amount = parseAmount(field.value);
                      if (amount !== null) {
                        field.onChange(formatAmount(amount, currency.minor_unit));
                      }
                      field.onBlur();
                    }}
                    {...describedBy}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'cost_center_id')}>
                {(field, describedBy) => (
                  <Select
                    aria-label={text.inLine(text.costCenterLabel, no)}
                    placeholder={text.costCenterLabel}
                    style={{ width: 220 }}
                    allowClear
                    showSearch={{ optionFilterProp: 'label' }}
                    options={lineOptions(options.cost_centers, heldCostCenters, field.value)}
                    value={field.value === '' ? undefined : field.value}
                    onChange={(value?: string) => {
                      field.onChange(value ?? '');
                    }}
                    {...describedBy}
                  />
                )}
              </FormField>
              <FormField control={control} name={linePath(index, 'memo')}>
                {(field, describedBy) => (
                  <Input
                    aria-label={text.inLine(text.memoLabel, no)}
                    placeholder={text.memoLabel}
                    style={{ width: 220 }}
                    value={field.value}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                    {...describedBy}
                  />
                )}
              </FormField>
              <Button
                aria-label={text.removeLine(no)}
                onClick={() => {
                  lines.remove(index);
                }}
              >
                ✕
              </Button>
            </Flex>
          );
        })}
        <Button
          style={{ marginBottom: token.marginMD }}
          onClick={() => {
            lines.append(emptyLine());
          }}
        >
          {text.addLine}
        </Button>
        <RunningTotals control={control} minorUnit={currency.minor_unit} />
        <Flex justify="end" gap={token.marginSM}>
          {journal === undefined ? (
            <Link to="/finance/manual-journals">{text.cancel}</Link>
          ) : (
            <Link
              to="/finance/manual-journals/$manualJournalId"
              params={{ manualJournalId: journal.id }}
            >
              {text.cancel}
            </Link>
          )}
          <Button
            type={canSubmit ? 'default' : 'primary'}
            htmlType="submit"
            loading={save.isPending && !submit.isPending}
            disabled={busy}
          >
            {text.save}
          </Button>
          {canSubmit && (
            <Button type="primary" loading={busy} onClick={() => void persist(true)()}>
              {text.saveAndSubmit}
            </Button>
          )}
        </Flex>
      </Form>
    </Card>
  );
}

interface BoundField<Name extends FieldPath<ManualJournalValues>> {
  name: Name;
  value: string;
  /** Takes an input change event or the new value, as react-hook-form does. */
  onChange: (eventOrValue: unknown) => void;
  onBlur: () => void;
}

interface FormFieldProps<Name extends FieldPath<ManualJournalValues>> {
  control: Control<ManualJournalValues>;
  name: Name;
  label?: string;
  id?: string;
  children: (
    field: BoundField<Name>,
    describedBy: { 'aria-invalid': boolean; 'aria-describedby'?: string },
  ) => ReactNode;
}

/**
 * A form field whose error (local or from the server) is linked to its input with
 * aria-describedby, as TextField does for plain text.
 */
function FormField<Name extends FieldPath<ManualJournalValues>>({
  control,
  name,
  label,
  id,
  children,
}: FormFieldProps<Name>) {
  const helpId = `manual-journal-${name.replaceAll('.', '-')}-help`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const value = typeof field.value === 'string' ? field.value : '';
        return (
          <Form.Item
            {...(label === undefined ? {} : { label })}
            {...(id === undefined ? {} : { htmlFor: id })}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            {children(
              { name, value, onChange: field.onChange, onBlur: field.onBlur },
              help === undefined
                ? { 'aria-invalid': false }
                : { 'aria-invalid': true, 'aria-describedby': helpId },
            )}
          </Form.Item>
        );
      }}
    />
  );
}

interface RunningTotalsProps {
  control: Control<ManualJournalValues>;
  minorUnit: number;
}

/** Total Debit, total Kredit and their difference, recomputed as the User types. */
function RunningTotals({ control, minorUnit }: RunningTotalsProps) {
  const { token } = theme.useToken();
  const lines = useWatch({ control, name: 'lines' });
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
          <output aria-labelledby={id}>{formatAmount(amount, minorUnit)}</output>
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
