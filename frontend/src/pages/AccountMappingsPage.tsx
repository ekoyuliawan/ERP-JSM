import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Alert, Button, Col, Flex, Form, Row, Select, Spin, Typography, theme } from 'antd';
import { useState } from 'react';

import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { Page } from '../components/Page';
import { RequirePermission } from '../components/RequirePermission';
import { FailureMessage } from '../components/FailureMessage';
import { SaveErrors } from '../components/SaveErrors';
import { StatusLabel } from '../components/StatusLabel';
import { SuccessMessage } from '../components/SuccessMessage';
import { useAccountMappings, useUpdateAccountMapping } from '../hooks/useAccountMappings';
import { useMe } from '../hooks/useAuth';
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

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const canUpdate = can(me.data, 'account_mapping.update');
  return (
    <Page title={text.title}>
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
      {/* A form as wide as the sheet is hard to scan on a wide screen. */}
      <Row>
        <Col xs={24} xl={16}>
          <LoadedContent message={text.loadFailed} query={query}>
            {() =>
              query.data === undefined ? (
                <Flex justify="center">
                  <Spin />
                </Flex>
              ) : (
                query.data.map((mapping) =>
                  // A locked mapping can no longer change, so even its editors only see it.
                  canUpdate && !mapping.locked ? (
                    // A new version means newer data: the editor starts over from it.
                    <MappingEditor
                      key={`${mapping.code}@${String(mapping.version)}`}
                      mapping={mapping}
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
              )
            }
          </LoadedContent>
        </Col>
      </Row>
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
  saving: boolean;
  onSave: (accountId: string) => void;
}

function MappingEditor({ mapping, saving, onSave }: MappingEditorProps) {
  const { label, hint } = codeText[mapping.code];
  const [chosen, setChosen] = useState<string | null>(mapping.account?.id ?? null);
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
            onChange={setChosen}
            notFoundContent={text.noCandidates}
            options={mapping.candidates.map((account) => ({
              value: account.id,
              label: accountLabel(account),
            }))}
          />
          {/* One per mapping, so none is the page's primary action. */}
          <Button
            htmlType="submit"
            aria-label={`${text.submit} ${label}`}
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
