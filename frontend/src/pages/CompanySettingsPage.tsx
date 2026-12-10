import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Card, Flex, Form, Input, Spin, Typography, theme } from 'antd';
import { type Control, Controller, useForm } from 'react-hook-form';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { useMe } from '../hooks/useAuth';
import { useCompanySettings, useUpdateCompanySettings } from '../hooks/useCompanySettings';
import type { CompanySettings } from '../lib/api/client';
import {
  PermissionDeniedError,
  ServerValidationError,
  VersionConflictError,
} from '../lib/api/errors';
import {
  type CompanySettingsFormValues,
  companySettingsFormSchema,
  editableFields,
  errorsWithoutField,
  toFormValues,
} from '../lib/companySettingsForm';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';

const text = messages.companySettings;
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' });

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

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={text.loadFailed} />;
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  const reload = () => {
    update.reset();
    void query.refetch();
  };
  const alertStyle = { marginBottom: token.marginMD };

  return (
    <Card title={text.title}>
      {update.isSuccess && <Alert type="success" showIcon style={alertStyle} title={text.saved} />}
      {update.error instanceof VersionConflictError && (
        <Alert
          type="warning"
          showIcon
          style={alertStyle}
          title={text.conflict}
          action={<Button onClick={reload}>{text.reload}</Button>}
        />
      )}
      {update.error instanceof ServerValidationError &&
        errorsWithoutField(update.error.fields).map(({ field, message }) => (
          <Alert
            key={field}
            type="error"
            showIcon
            style={alertStyle}
            title={`${field}: ${message}`}
          />
        ))}
      {update.isError &&
        !(update.error instanceof VersionConflictError) &&
        !(update.error instanceof ServerValidationError) && (
          <Alert type="error" showIcon style={alertStyle} title={text.saveFailed} />
        )}
      {/* A new version (saved or reloaded) remounts the form with that version's values. */}
      <CompanySettingsForm
        key={query.data.version}
        settings={query.data}
        editable={can(me.data, 'company_settings.update')}
        saving={update.isPending}
        onSave={update.mutateAsync}
      />
      <Typography.Text type="secondary">{lastChange(query.data)}</Typography.Text>
    </Card>
  );
}

function lastChange(settings: CompanySettings): string {
  const at = dateTimeFormat.format(new Date(settings.updated_at));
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
  const { control, handleSubmit, setError } = useForm<CompanySettingsFormValues>({
    resolver: zodResolver(companySettingsFormSchema),
    // Validate as soon as a field is left, then on every keystroke while it is invalid.
    mode: 'onTouched',
    defaultValues: toFormValues(settings),
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await onSave(values);
    } catch (error) {
      // Other failures are shown above the form by the page.
      if (error instanceof ServerValidationError) {
        for (const { field, message } of error.fields) {
          const name = editableFields.find((candidate) => candidate === field);
          if (name !== undefined) {
            setError(name, { message });
          }
        }
      }
    }
  });

  return (
    <Form
      layout="vertical"
      disabled={!editable}
      aria-label={text.title}
      onFinish={() => void onSubmit()}
      noValidate
    >
      <TextField control={control} name="legal_name" label={text.legalNameLabel} />
      <TextField control={control} name="npwp" label={text.npwpLabel} />
      <TextField control={control} name="nitku" label={text.nitkuLabel} />
      <TextField control={control} name="address" label={text.addressLabel} multiline />
      <Form.Item
        label={text.baseCurrencyLabel}
        htmlFor="company-base-currency"
        extra={text.baseCurrencyHelp}
      >
        <Input id="company-base-currency" value={settings.base_currency_code} readOnly disabled />
      </Form.Item>
      {editable && (
        <Form.Item>
          <Button type="primary" htmlType="submit" loading={saving}>
            {text.submit}
          </Button>
        </Form.Item>
      )}
    </Form>
  );
}

interface TextFieldProps {
  control: Control<CompanySettingsFormValues>;
  name: (typeof editableFields)[number];
  label: string;
  multiline?: boolean;
}

// The error is linked to its input with aria-describedby, so assistive technology (and
// the tests) read it as that field's description.
function TextField({ control, name, label, multiline = false }: TextFieldProps) {
  const id = `company-${name}`;
  const helpId = `${id}-help`;
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => {
        const help = fieldState.error?.message;
        const inputProps = {
          ...field,
          id,
          'aria-invalid': help !== undefined,
          'aria-describedby': help === undefined ? undefined : helpId,
        };
        return (
          <Form.Item
            label={label}
            htmlFor={id}
            validateStatus={help === undefined ? '' : 'error'}
            help={help === undefined ? undefined : <span id={helpId}>{help}</span>}
          >
            {multiline ? <Input.TextArea {...inputProps} autoSize /> : <Input {...inputProps} />}
          </Form.Item>
        );
      }}
    />
  );
}
