import { Alert, Card, Checkbox, Col, Flex, Form, Row, theme, Typography } from 'antd';
import { useWatch } from 'react-hook-form';

import { CardColumns, CardSection, cardFormClass } from '../components/CardColumns';
import { RequirePermission } from '../components/RequirePermission';
import { SettingsPage, SettingsSaveBar } from '../components/SettingsPage';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { useApprovalSettings, useUpdateApprovalSettings } from '../hooks/useApprovalSettings';
import { useMe } from '../hooks/useAuth';
import { useSettingsForm } from '../hooks/useSettingsForm';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type {
  ApprovableDocumentType,
  ApprovalSettings,
  UpdateApprovalSettingsRequest,
} from '../lib/api/client';
import { formatDateTime } from '../lib/dates';
import { Controller } from '../lib/formController';
import { messages } from '../lib/messages';
import { navModules } from '../lib/navigation';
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
  forbidOwnPosting: boolean;
}

/** `types` under the module whose menu holds their list, modules and kinds in the menu's order. */
function byModule(types: readonly ApprovableDocumentType[]) {
  return navModules.flatMap(({ label, pages }) => {
    const kinds = pages.flatMap((page) =>
      types.filter((type) => sourceDocuments[type].routes.list.to === page.to.to),
    );
    return kinds.length === 0 ? [] : [{ label, kinds }];
  });
}

/** Kept in one order: the form compares the lists by it, and a box ticked again is added last. */
const inOrder = (
  settings: ApprovalSettings,
  chosen: readonly ApprovableDocumentType[],
): ApprovableDocumentType[] =>
  settings.approvable_document_types.filter((type) => chosen.includes(type));

const toValues = (settings: ApprovalSettings): ApprovalSettingsValues => ({
  required: inOrder(settings, settings.required_document_types),
  forbidOwnPosting: settings.forbid_posting_own_submission,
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
  onSave: (body: UpdateApprovalSettingsRequest) => Promise<ApprovalSettings>;
}) {
  const { token } = theme.useToken();
  const { control, handleSubmit, formState, start, saveThrough } = useSettingsForm<
    ApprovalSettings,
    ApprovalSettingsValues
  >(settings, toValues);
  const unsaved = useUnsavedChanges(formState.isDirty, { savedInPlace });

  const forbidOwnPosting = useWatch({ control, name: 'forbidOwnPosting' });

  const onSubmit = handleSubmit(async ({ required, forbidOwnPosting: forbid }) => {
    try {
      await saveThrough(() =>
        onSave({
          version: start.version,
          required_document_types: required,
          forbid_posting_own_submission: forbid,
        }),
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
            <>
              {/* Beside the boxes, so that they are seen however many kinds there are. */}
              <Card>
                <Flex vertical gap={token.marginXS}>
                  {text.reminders.map((reminder) => (
                    <Typography.Text key={reminder} type="secondary">
                      {reminder}
                    </Typography.Text>
                  ))}
                </Flex>
              </Card>
              <Card>
                <Typography.Text type="secondary">
                  {settings.updated_at === undefined || settings.updated_by === undefined
                    ? text.neverChanged
                    : text.updatedBy(formatDateTime(settings.updated_at), settings.updated_by.name)}
                </Typography.Text>
              </Card>
            </>
          }
        >
          <CardSection title={text.typesSection}>
            <Typography.Paragraph>{text.typesHelp}</Typography.Paragraph>
            <Typography.Paragraph>{text.suggestion}</Typography.Paragraph>
            <Controller
              name="required"
              control={control}
              render={({ field }) => (
                <Checkbox.Group
                  aria-label={text.typesSection}
                  value={field.value}
                  onChange={(chosen: ApprovableDocumentType[]) => {
                    field.onChange(inOrder(settings, chosen));
                  }}
                  style={{ display: 'block' }}
                >
                  <Row gutter={[token.margin, token.margin]}>
                    {byModule(settings.approvable_document_types).map(({ label, kinds }) => (
                      <Col key={label} xs={24} sm={12} xxl={6}>
                        <Flex vertical gap={token.marginXS} role="group" aria-label={label}>
                          <Typography.Text strong>{label}</Typography.Text>
                          {kinds.map((type) => (
                            <Checkbox key={type} value={type}>
                              {sourceDocuments[type].label}
                            </Checkbox>
                          ))}
                        </Flex>
                      </Col>
                    ))}
                  </Row>
                </Checkbox.Group>
              )}
            />
          </CardSection>
          <CardSection title={text.separationSection}>
            <Flex vertical gap={token.marginXS} align="flex-start">
              <Controller
                name="forbidOwnPosting"
                control={control}
                render={({ field }) => (
                  <Checkbox
                    checked={field.value}
                    onChange={(event) => {
                      field.onChange(event.target.checked);
                    }}
                  >
                    {text.forbidOwnPosting}
                  </Checkbox>
                )}
              />
              <Typography.Text type="secondary">{text.forbidOwnPostingHelp}</Typography.Text>
              {forbidOwnPosting && !start.forbid_posting_own_submission && (
                <Alert type="warning" showIcon title={text.forbidOwnPostingWarning} />
              )}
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
