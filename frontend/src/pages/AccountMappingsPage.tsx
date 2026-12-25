import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Alert, Button, Flex, Form, Select, Typography, theme } from 'antd';
import { useState } from 'react';

import { Forbidden } from '../components/Forbidden';
import { FormColumn } from '../components/FormColumn';
import { LoadedData } from '../components/LoadedContent';
import { Page } from '../components/Page';
import { RequirePermission } from '../components/RequirePermission';
import { FailureMessage } from '../components/FailureMessage';
import { SaveErrors } from '../components/SaveErrors';
import { StatusLabel } from '../components/StatusLabel';
import { SuccessMessage } from '../components/SuccessMessage';
import { UnsavedChangesDialog } from '../components/UnsavedChangesDialog';
import { useAccountMappings, useUpdateAccountMapping } from '../hooks/useAccountMappings';
import { useMe } from '../hooks/useAuth';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { AccountMapping, AccountMappingCode, AccountRef } from '../lib/api/client';
import { AccountMappingLockedError, PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';

const text = messages.accountMappings;
const codeText: Record<AccountMappingCode, { label: string; hint: string }> = text.codes;

export function AccountMappingsPage() {
  return (
    <RequirePermission permission="account_mapping.read">
      <AccountMappingsContent />
    </RequirePermission>
  );
}

function AccountMappingsContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const query = useAccountMappings();
  const mutation = useUpdateAccountMapping();
  // What was chosen and not yet saved, of one version of each mapping: newer data starts over.
  const [choices, setChoices] = useState<ReadonlyMap<string, string>>(new Map());
  const versionKey = ({ code, version }: AccountMapping) => `${code}@${String(version)}`;
  const chosenFor = (mapping: AccountMapping) =>
    choices.get(versionKey(mapping)) ?? mapping.account?.id ?? null;
  // A refused read takes the page, and what was chosen on it, off the screen.
  const forbidden = query.error instanceof PermissionDeniedError;
  const canUpdate = !forbidden && me.data !== undefined && can(me.data, 'account_mapping.update');
  // A locked mapping can no longer change, so even its editors only see it.
  const editable = (mapping: AccountMapping) => canUpdate && !mapping.locked;
  // One question for the page: a blocker per mapping would ask once for each.
  const unsaved = useUnsavedChanges(
    (query.data ?? []).some(
      (mapping) => editable(mapping) && chosenFor(mapping) !== (mapping.account?.id ?? null),
    ),
    { savedInPlace: mutation.isSuccess },
  );

  if (forbidden) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  return (
    <Page title={text.title}>
      <UnsavedChangesDialog changes={unsaved} />
      {mutation.isSuccess && <SuccessMessage message={text.saved} />}
      {mutation.error instanceof AccountMappingLockedError ? (
        <FailureMessage failure={mutation.error}>
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={text.lockedError}
          />
        </FailureMessage>
      ) : (
        <SaveErrors
          error={mutation.error}
          fields={[]}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      )}
      <FormColumn>
        <LoadedData message={text.loadFailed} query={query}>
          {(mappings) =>
            mappings.map((mapping) =>
              editable(mapping) ? (
                <MappingEditor
                  key={versionKey(mapping)}
                  mapping={mapping}
                  chosen={chosenFor(mapping)}
                  onChoose={(accountId) => {
                    setChoices((current) => new Map(current).set(versionKey(mapping), accountId));
                  }}
                  saving={mutation.isPending}
                  onSave={(accountId) => {
                    mutation.mutate({
                      code: mapping.code,
                      body: { account_id: accountId, version: mapping.version },
                    });
                  }}
                />
              ) : (
                <MappingView key={mapping.code} mapping={mapping} />
              ),
            )
          }
        </LoadedData>
      </FormColumn>
    </Page>
  );
}

function accountLabel({ code, name }: AccountRef): string {
  return `${code} · ${name}`;
}

function Unmapped({ mapping }: { mapping: AccountMapping }) {
  return mapping.account === null ? (
    <StatusLabel Icon={WarningIcon} tone="submitted">
      {text.unmapped}
    </StatusLabel>
  ) : null;
}

function MappingView({ mapping }: { mapping: AccountMapping }) {
  const { label, hint } = codeText[mapping.code];
  return (
    <Form layout="vertical" aria-label={label}>
      <Form.Item label={label} extra={mapping.locked ? text.lockedHint : hint}>
        {mapping.account === null ? (
          <Unmapped mapping={mapping} />
        ) : (
          <Flex gap="small" align="center">
            <Typography.Text>{accountLabel(mapping.account)}</Typography.Text>
            {mapping.locked && (
              <StatusLabel Icon={LockSimpleIcon} tone="voided">
                {text.locked}
              </StatusLabel>
            )}
          </Flex>
        )}
      </Form.Item>
    </Form>
  );
}

interface MappingEditorProps {
  mapping: AccountMapping;
  chosen: string | null;
  onChoose: (accountId: string) => void;
  saving: boolean;
  onSave: (accountId: string) => void;
}

function MappingEditor({ mapping, chosen, onChoose, saving, onSave }: MappingEditorProps) {
  const { label, hint } = codeText[mapping.code];
  const id = `account-mapping-${mapping.code}`;
  return (
    <Form
      layout="vertical"
      aria-label={label}
      onFinish={() => {
        if (chosen !== null) {
          onSave(chosen);
        }
      }}
    >
      <Form.Item
        label={label}
        htmlFor={id}
        extra={
          <>
            <Unmapped mapping={mapping} /> {hint}
          </>
        }
      >
        <Flex gap="small">
          <Select
            id={id}
            style={{ minWidth: 320 }}
            placeholder={text.placeholder}
            value={chosen}
            onChange={onChoose}
            notFoundContent={text.noCandidates}
            options={mapping.candidates.map((account) => ({
              value: account.id,
              label: accountLabel(account),
            }))}
          />
          {/* One per mapping, so none is the page's primary action. */}
          <Button
            htmlType="submit"
            aria-label={text.submitRow(label)}
            loading={saving}
            disabled={chosen === null || chosen === mapping.account?.id}
          >
            {text.submit}
          </Button>
        </Flex>
      </Form.Item>
    </Form>
  );
}
