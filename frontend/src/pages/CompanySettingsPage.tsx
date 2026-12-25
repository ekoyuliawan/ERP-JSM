import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Form, Input, Select, Typography, theme } from 'antd';
import { type Control, Controller, useForm } from 'react-hook-form';

import { FailureMessage } from '../components/FailureMessage';
import { Forbidden } from '../components/Forbidden';
import { FormColumn } from '../components/FormColumn';
import { LoadedData } from '../components/LoadedContent';
import { requiredMark } from '../components/RequiredMark';
import { Page } from '../components/Page';
import { TextField } from '../components/TextField';
import { RequirePermission } from '../components/RequirePermission';
import { SaveErrors } from '../components/SaveErrors';
import { SuccessMessage } from '../components/SuccessMessage';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { useMe } from '../hooks/useAuth';
import { useCompanySettings, useUpdateCompanySettings } from '../hooks/useCompanySettings';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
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

const text = messages.companySettings;

export function CompanySettingsPage() {
  return (
    <RequirePermission permission="company_settings.read">
      <CompanySettingsContent />
    </RequirePermission>
  );
}

function CompanySettingsContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const query = useCompanySettings();
  const update = useUpdateCompanySettings();
  const keepFocus = useKeepFocusInPage();

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const reload = () => {
    update.reset();
    void query.refetch();
  };
  const alertStyle = { marginBottom: token.marginMD };

  return (
    <Page title={text.title}>
      {update.isSuccess && <SuccessMessage message={text.saved} />}
      {update.error instanceof VersionConflictError ? (
        // Muat ulang takes the message, and its button, off the page.
        <div ref={keepFocus}>
          <FailureMessage failure={update.error}>
            <Alert
              type="warning"
              showIcon
              style={alertStyle}
              title={text.conflict}
              action={<Button onClick={reload}>{text.reload}</Button>}
            />
          </FailureMessage>
        </div>
      ) : (
        <SaveErrors
          error={update.error}
          fields={editableFields}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      )}
      <FormColumn>
        <LoadedData message={text.loadFailed} query={query}>
          {(settings) => (
            <>
              {/* A new version (saved or reloaded) remounts the form with that version's values. */}
              <CompanySettingsForm
                key={settings.version}
                settings={settings}
                editable={can(me.data, 'company_settings.update')}
                saving={update.isPending}
                onSave={update.mutateAsync}
              />
              <Typography.Text type="secondary">{lastChange(settings)}</Typography.Text>
            </>
          )}
        </LoadedData>
      </FormColumn>
    </Page>
  );
}

function lastChange(settings: CompanySettings): string {
  const at = formatDateTime(settings.updated_at);
  return settings.updated_by === undefined
    ? text.provisionedAt(at)
    : text.updatedBy(at, settings.updated_by.email);
}

interface CompanySettingsFormProps {
  settings: CompanySettings;
  // Without company_settings.update the form stays read-only and has no save button.
  editable: boolean;
  saving: boolean;
  onSave: (values: CompanySettingsFormValues) => Promise<CompanySettings>;
}

function CompanySettingsForm({ settings, editable, saving, onSave }: CompanySettingsFormProps) {
  const { control, handleSubmit, setError, formState } = useForm<CompanySettingsFormValues>({
    resolver: zodResolver(companySettingsFormSchema),
    // Validate as soon as a field is left, then on every keystroke while it is invalid.
    mode: 'onTouched',
    defaultValues: toFormValues(settings),
  });
  // A save that goes through takes this form away, for one of the new version.
  const unsaved = useUnsavedChanges(formState.isDirty);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await onSave(values);
    } catch (error) {
      // Other failures are shown above the form by the page.
      placeServerErrors(error, editableFields, setError);
    }
  });

  return (
    <>
      <UnsavedChangesDialog changes={unsaved} />
      <Form
        layout="vertical"
        requiredMark={requiredMark}
        disabled={!editable}
        aria-label={text.title}
        onFinish={() => void onSubmit()}
        noValidate
      >
        <TextField
          control={control}
          idPrefix="company"
          name="legal_name"
          label={text.legalNameLabel}
          required
        />
        <TextField
          control={control}
          idPrefix="company"
          name="npwp"
          label={text.npwpLabel}
          required
        />
        <TextField control={control} idPrefix="company" name="nitku" label={text.nitkuLabel} />
        <TextField
          control={control}
          idPrefix="company"
          name="address"
          label={text.addressLabel}
          multiline
        />
        <TextField
          control={control}
          idPrefix="company"
          name="payment_instructions"
          label={text.paymentInstructionsLabel}
          multiline
        />
        <Form.Item
          label={text.baseCurrencyLabel}
          htmlFor="company-base-currency"
          extra={text.baseCurrencyHelp}
        >
          <Input id="company-base-currency" value={settings.base_currency_code} readOnly disabled />
        </Form.Item>
        <FiscalYearStartMonthField
          control={control}
          locked={settings.fiscal_year_start_month_locked}
        />
        {editable && (
          <Form.Item>
            <Button type="primary" htmlType="submit" loading={saving}>
              {text.submit}
            </Button>
          </Form.Item>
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
            <Select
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
