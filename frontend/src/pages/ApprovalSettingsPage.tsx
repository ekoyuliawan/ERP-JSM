import { Card, Checkbox, Flex, Form, theme, Typography } from 'antd';
import { Controller } from 'react-hook-form';

import { CardColumns, CardSection, cardFormClass } from '../components/CardColumns';
import { RequirePermission } from '../components/RequirePermission';
import { SettingsPage, SettingsSaveBar } from '../components/SettingsPage';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { useApprovalSettings, useUpdateApprovalSettings } from '../hooks/useApprovalSettings';
import { useMe } from '../hooks/useAuth';
import { useSettingsForm } from '../hooks/useSettingsForm';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { ApprovableDocumentType, ApprovalSettings } from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { sourceDocuments } from '../lib/sourceDocuments';

const text = messages.approvalSettings;

export function ApprovalSettingsPage() {
  return (
    <RequirePermission permission="approval_settings.read">
      <ApprovalSettingsContent />
    </RequirePermission>
  );
}

function ApprovalSettingsContent() {
  const me = useMe();
  const query = useApprovalSettings();
  const update = useUpdateApprovalSettings();

  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  return (
    <SettingsPage title={text.title} text={text} query={query} update={update} fields={[]}>
      {(settings) => (
        <ApprovalSettingsForm
          settings={settings}
          editable={can(me.data, 'approval_settings.update')}
          saving={update.isPending}
          savedInPlace={update.isSuccess}
          onSave={update.mutateAsync}
        />
      )}
    </SettingsPage>
  );
}

interface ApprovalSettingsValues {
  required: ApprovableDocumentType[];
}

const toValues = (settings: ApprovalSettings): ApprovalSettingsValues => ({
  required: settings.required_document_types,
});

function ApprovalSettingsForm({
  settings,
  editable,
  saving,
  savedInPlace,
  onSave,
}: {
  settings: ApprovalSettings;
  editable: boolean;
  saving: boolean;
  savedInPlace: boolean;
  onSave: (body: {
    version: number;
    required_document_types: ApprovableDocumentType[];
  }) => Promise<ApprovalSettings>;
}) {
  const { token } = theme.useToken();
  const { control, handleSubmit, formState, start, saveThrough } = useSettingsForm<
    ApprovalSettings,
    ApprovalSettingsValues
  >(settings, toValues);
  const unsaved = useUnsavedChanges(formState.isDirty, { savedInPlace });

  const onSubmit = handleSubmit(async ({ required }) => {
    try {
      await saveThrough(() =>
        onSave({ version: start.version, required_document_types: required }),
      );
    } catch {
      // Shown above the form by the page.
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
        disabled={!editable}
        aria-label={text.title}
        onFinish={() => void onSubmit()}
        className={cardFormClass}
      >
        <CardColumns
          aside={
            <Card>
              <Typography.Text type="secondary">
                {settings.updated_at === undefined || settings.updated_by === undefined
                  ? text.neverChanged
                  : text.updatedBy(formatDateTime(settings.updated_at), settings.updated_by.name)}
              </Typography.Text>
            </Card>
          }
        >
          <CardSection title={text.typesSection}>
            <Typography.Paragraph>{text.typesHelp}</Typography.Paragraph>
            <Controller
              name="required"
              control={control}
              render={({ field }) => (
                <Checkbox.Group
                  aria-label={text.typesSection}
                  value={field.value}
                  onChange={field.onChange}
                  style={{ marginBottom: token.margin }}
                >
                  <Flex vertical gap={token.marginXS}>
                    {settings.approvable_document_types.map((type) => (
                      <Checkbox key={type} value={type}>
                        {sourceDocuments[type].label}
                      </Checkbox>
                    ))}
                  </Flex>
                </Checkbox.Group>
              )}
            />
            <Flex vertical gap={token.marginXS}>
              {text.reminders.map((reminder) => (
                <Typography.Text key={reminder} type="secondary">
                  {reminder}
                </Typography.Text>
              ))}
            </Flex>
          </CardSection>
        </CardColumns>
        {editable && (
          <SettingsSaveBar
            submitCount={formState.submitCount}
            changed={formState.isDirty}
            saving={saving}
            submitLabel={text.submit}
          />
        )}
      </Form>
    </>
  );
}
