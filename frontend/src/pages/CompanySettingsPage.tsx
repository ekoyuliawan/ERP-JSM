import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Card, Form, Input, Typography } from 'antd';
import { type ReactNode, useState } from 'react';
import { type Control, Controller, useForm } from 'react-hook-form';

import { CompanyLogoField } from '../components/CompanyLogoField';
import { cardFormClass, CardColumns, CardSection, FieldPair } from '../components/CardColumns';
import { Forbidden } from '../components/Forbidden';
import { FormBar } from '../components/FormBar';
import { LoadedContent } from '../components/LoadedContent';
import { ContentOutline } from '../components/LoadOutline';
import { requiredMark } from '../components/RequiredMark';
import { Page } from '../components/Page';
import { TextField } from '../components/TextField';
import { ReloadableConflict } from '../components/ReloadableConflict';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { SuccessMessage } from '../components/SuccessMessage';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { useMe } from '../hooks/useAuth';
import { useCompanySettings, useUpdateCompanySettings } from '../hooks/useCompanySettings';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { CompanySettings } from '../lib/api/client';
import { PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import {
  type CompanySettingsFormValues,
  companySettingsFormSchema,
  editableFields,
  toFormValues,
} from '../lib/companySettingsForm';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { monthOptions } from '../lib/months';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';
import { SelectInput } from '../components/SelectInput';

const text = messages.companySettings;

export function CompanySettingsPage() {
  return (
    <RequirePermission permission="company_settings.read">
      <CompanySettingsContent />
    </RequirePermission>
  );
}

function CompanySettingsContent() {
  const me = useMe();
  const query = useCompanySettings();
  const update = useUpdateCompanySettings();

  // Counts the Muat ulang that went through: each starts the form over from what it loaded.
  const [reloads, setReloads] = useState(0);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const reload = async () => {
    // A load that fails keeps what was typed, and the message with its button.
    const { isSuccess } = await query.refetch();
    if (isSuccess) {
      update.reset();
      setReloads((count) => count + 1);
    }
  };

  return (
    <Page title={text.title} paper={false}>
      {update.isSuccess && <SuccessMessage message={text.saved} />}
      {update.error instanceof VersionConflictError ? (
        <ReloadableConflict
          failure={update.error}
          message={text.conflict}
          reloading={query.isFetching}
          onReload={() => void reload()}
        />
      ) : (
        <SaveErrors
          error={update.error}
          fields={editableFields}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      )}
      <LoadedContent fill message={text.loadFailed} query={query}>
        {() =>
          query.data === undefined ? (
            <ContentOutline />
          ) : (
            <CompanySettingsForm
              key={reloads}
              settings={query.data}
              editable={can(me.data, 'company_settings.update')}
              saving={update.isPending}
              savedInPlace={update.isSuccess}
              onSave={update.mutateAsync}
              aside={
                <>
                  <CardSection title={text.logoLabel}>
                    <CompanyLogoField
                      version={me.data.company.logo_version}
                      editable={can(me.data, 'company_settings.update')}
                    />
                  </CardSection>
                  <Card>
                    <Typography.Text type="secondary">{lastChange(query.data)}</Typography.Text>
                  </Card>
                </>
              }
            />
          )
        }
      </LoadedContent>
    </Page>
  );
}

function lastChange(settings: CompanySettings): string {
  const at = formatDateTime(settings.updated_at);
  return settings.updated_by === undefined
    ? text.provisionedAt(at)
    : text.updatedBy(at, settings.updated_by.name);
}

interface CompanySettingsFormProps {
  settings: CompanySettings;
  // Without company_settings.update the form stays read-only and has no save button.
  editable: boolean;
  saving: boolean;
  savedInPlace: boolean;
  onSave: (values: CompanySettingsFormValues) => Promise<CompanySettings>;
  /** What stands beside the fields and is not saved with them. */
  aside: ReactNode;
}

function CompanySettingsForm({
  settings,
  editable,
  saving,
  savedInPlace,
  onSave,
  aside,
}: CompanySettingsFormProps) {
  // What the input on screen started from, its version included. Newer data takes its place only
  // while nothing is unsaved: a save then sends the version the edit started from, so what someone
  // else saved meanwhile is reported as a conflict instead of being overwritten.
  const [start, setStart] = useState(settings);
  const { control, handleSubmit, setError, formState, getValues, reset } =
    useForm<CompanySettingsFormValues>({
      resolver: zodResolver(companySettingsFormSchema),
      // Validate as soon as a field is left, then on every keystroke while it is invalid.
      mode: 'onTouched',
      values: toFormValues(start),
      // What was typed while a save ran stays, over the values it saved.
      resetOptions: { keepDirtyValues: true },
    });
  if (!formState.isDirty && start.version !== settings.version) {
    setStart(settings);
  }
  const unsaved = useUnsavedChanges(formState.isDirty, { savedInPlace });

  const onSubmit = handleSubmit(async (values) => {
    const sent = JSON.stringify(getValues());
    try {
      const saved = await onSave(values);
      // Nothing typed meanwhile: the form shows what was saved, as the server trimmed it.
      if (JSON.stringify(getValues()) === sent) {
        reset(toFormValues(saved), { keepDirtyValues: false });
      }
      setStart(saved);
    } catch (error) {
      // Other failures are shown above the form by the page.
      placeServerErrors(error, editableFields, setError);
    }
  });

  return (
    <>
      <UnsavedChangesDialog
        changes={unsaved}
        title={messages.unsavedChanges.discardTitle(text.title)}
      />
      <Form
        layout="vertical"
        requiredMark={requiredMark}
        disabled={!editable}
        aria-label={text.title}
        onFinish={() => void onSubmit()}
        noValidate
        className={cardFormClass}
      >
        <CardColumns aside={aside}>
          <CardSection title={text.identitySection}>
            <TextField
              control={control}
              idPrefix="company"
              name="legal_name"
              label={text.legalNameLabel}
              required
            />
            <FieldPair>
              <TextField
                control={control}
                idPrefix="company"
                name="npwp"
                label={text.npwpLabel}
                required
              />
              <TextField
                control={control}
                idPrefix="company"
                name="nitku"
                label={text.nitkuLabel}
              />
            </FieldPair>
            <TextField
              control={control}
              idPrefix="company"
              name="address"
              label={text.addressLabel}
              multiline
            />
            <FieldPair>
              <TextField
                control={control}
                idPrefix="company"
                name="phone"
                label={text.phoneLabel}
              />
              <TextField
                control={control}
                idPrefix="company"
                name="email"
                label={text.emailLabel}
              />
            </FieldPair>
          </CardSection>
          <CardSection title={text.printSection}>
            <TextField
              control={control}
              idPrefix="company"
              name="payment_instructions"
              label={text.paymentInstructionsLabel}
              multiline
            />
            <FieldPair>
              <TextField
                control={control}
                idPrefix="company"
                name="signatory_name"
                label={text.signatoryNameLabel}
              />
              <TextField
                control={control}
                idPrefix="company"
                name="signatory_title"
                label={text.signatoryTitleLabel}
              />
            </FieldPair>
            <TextField
              control={control}
              idPrefix="company"
              name="signing_city"
              label={text.signingCityLabel}
            />
          </CardSection>
          <CardSection title={text.accountingSection}>
            <Form.Item
              label={text.baseCurrencyLabel}
              htmlFor="company-base-currency"
              extra={text.baseCurrencyHelp}
            >
              <Input
                id="company-base-currency"
                value={settings.base_currency_code}
                readOnly
                disabled
              />
            </Form.Item>
            <FiscalYearStartMonthField
              control={control}
              locked={settings.fiscal_year_start_month_locked}
            />
          </CardSection>
        </CardColumns>
        {editable && (
          <FormBar
            errorCount={Object.keys(formState.errors).length}
            submitCount={formState.submitCount}
            hints={
              <Typography.Text type="secondary">
                {formState.isDirty ? messages.masterPage.changed : messages.masterPage.unchanged}
              </Typography.Text>
            }
            total={null}
          >
            <Button
              type={formState.isDirty ? 'primary' : 'default'}
              htmlType="submit"
              loading={saving}
            >
              {text.submit}
            </Button>
          </FormBar>
        )}
      </Form>
    </>
  );
}

interface FiscalYearStartMonthFieldProps {
  control: Control<CompanySettingsFormValues>;
  /** Once a Fiscal Period exists the month is shown but cannot change (ADR 0008). */
  locked: boolean;
}

function FiscalYearStartMonthField({ control, locked }: FiscalYearStartMonthFieldProps) {
  const id = 'company-fiscal-year-start-month';
  const hintId = `${id}-hint`;
  const helpId = `${id}-help`;
  return (
    <Controller
      name="fiscal_year_start_month"
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const describedBy = [locked ? hintId : '', help === undefined ? '' : helpId]
          .filter((part) => part !== '')
          .join(' ');
        return (
          <Form.Item
            label={text.fiscalYearStartMonthLabel}
            htmlFor={id}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
            extra={locked ? <span id={hintId}>{text.fiscalYearStartMonthLocked}</span> : undefined}
          >
            <SelectInput
              ref={field.ref}
              id={id}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              options={monthOptions}
              {...(locked ? { disabled: true } : {})}
              aria-invalid={help !== undefined}
              aria-describedby={describedBy === '' ? undefined : describedBy}
            />
          </Form.Item>
        );
      }}
    />
  );
}
