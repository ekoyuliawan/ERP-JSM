import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Alert, Button, ConfigProvider, Form, theme } from 'antd';
import { useState } from 'react';

import { CutText } from '../components/CutText';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { ContentOutline } from '../components/LoadOutline';
import { ListNotices } from '../components/MasterList';
import { Page } from '../components/Page';
import { ReloadableConflict } from '../components/ReloadableConflict';
import { ReportSheet } from '../components/ReportSheet';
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
import {
  AccountMappingLockedError,
  PermissionDeniedError,
  VersionConflictError,
} from '../lib/api/errors';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { SelectInput } from '../components/SelectInput';
import { listBarTheme } from '../theme';
import styles from './AccountMappingsPage.module.css';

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
  // What was chosen and not yet saved, with the version each choice started from: newer data does
  // not take its place, and saving it over someone else's change is reported as a conflict.
  const [choices, setChoices] = useState<ReadonlyMap<AccountMappingCode, Choice>>(new Map());
  const mutation = useUpdateAccountMapping((saved) => {
    // What was chosen while this save ran starts from what it saved.
    setChoices((current) => {
      const choice = current.get(saved.code);
      return choice === undefined
        ? current
        : new Map(current).set(saved.code, { ...choice, version: saved.version });
    });
  });
  // A choice the server now holds, saved here or elsewhere, is no longer unsaved. While its own
  // mapping is being saved the server's Akun is about to change, so it is not judged yet.
  const savingCode = mutation.isPending ? mutation.variables.code : undefined;
  const settled = (query.data ?? []).filter((mapping) => {
    const choice = choices.get(mapping.code);
    return (
      mapping.code !== savingCode &&
      choice !== undefined &&
      choice.accountId === mapping.account?.id
    );
  });
  if (settled.length > 0) {
    setChoices((current) => without(current, ...settled.map(({ code }) => code)));
  }
  // The conflict Muat ulang has answered. The mutation itself is left alone: by the time the
  // load is in, it may be another mapping's save.
  const [answered, setAnswered] = useState<Error>();
  const failure = mutation.error === answered ? null : mutation.error;
  const chosenFor = (mapping: AccountMapping) =>
    choices.get(mapping.code)?.accountId ?? mapping.account?.id ?? null;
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

  const reload = async (conflict: Error, code: AccountMappingCode) => {
    // A load that fails keeps what was chosen, and the message with its button.
    const { isSuccess } = await query.refetch();
    if (isSuccess) {
      setAnswered(conflict);
      setChoices((current) => without(current, code));
    }
  };

  return (
    <Page fill title={text.title}>
      <UnsavedChangesDialog changes={unsaved} />
      <ListNotices>
        {mutation.isSuccess && <SuccessMessage message={text.saved} />}
        {failure instanceof VersionConflictError && mutation.variables !== undefined ? (
          <ReloadableConflict
            failure={failure}
            message={text.conflict}
            reloading={query.isFetching}
            onReload={() => void reload(failure, mutation.variables.code)}
          />
        ) : failure instanceof AccountMappingLockedError && mutation.variables !== undefined ? (
          <FailureMessage failure={failure}>
            <Alert
              type="error"
              showIcon
              style={{ marginBottom: token.marginMD }}
              title={text.lockedError(codeText[mutation.variables.code].label)}
            />
          </FailureMessage>
        ) : (
          <SaveErrors
            error={failure}
            fields={[]}
            conflictMessage={text.conflict}
            failedMessage={text.saveFailed}
          />
        )}
      </ListNotices>
      <LoadedContent fill message={text.loadFailed} query={query}>
        {() =>
          query.data === undefined ? (
            <ContentOutline />
          ) : (
            <ReportSheet label={text.title}>
              <div className={styles.head} aria-hidden>
                <span>{text.mappingColumn}</span>
                <span>{text.accountColumn}</span>
                <span>{text.noteColumn}</span>
              </div>
              <ConfigProvider theme={listBarTheme}>
                {query.data.map((mapping) =>
                  editable(mapping) ? (
                    <MappingEditor
                      key={mapping.code}
                      mapping={mapping}
                      chosen={chosenFor(mapping)}
                      onChoose={(accountId) => {
                        setChoices((current) =>
                          new Map(current).set(mapping.code, {
                            accountId,
                            version: current.get(mapping.code)?.version ?? mapping.version,
                          }),
                        );
                      }}
                      saving={mutation.isPending}
                      onSave={(accountId) => {
                        mutation.mutate({
                          code: mapping.code,
                          body: {
                            account_id: accountId,
                            version: choices.get(mapping.code)?.version ?? mapping.version,
                          },
                        });
                      }}
                    />
                  ) : (
                    <MappingView key={mapping.code} mapping={mapping} />
                  ),
                )}
              </ConfigProvider>
            </ReportSheet>
          )
        }
      </LoadedContent>
    </Page>
  );
}

interface Choice {
  accountId: string;
  version: number;
}

function without(
  choices: ReadonlyMap<AccountMappingCode, Choice>,
  ...codes: AccountMappingCode[]
): ReadonlyMap<AccountMappingCode, Choice> {
  const rest = new Map(choices);
  for (const code of codes) {
    rest.delete(code);
  }
  return rest;
}

function accountLabel({ code, name }: AccountRef): string {
  return `${code} · ${name}`;
}

function Unmapped({ mapping }: { mapping: AccountMapping }) {
  return mapping.account === null ? (
    <StatusLabel Icon={WarningIcon} tone="attention">
      {text.unmapped}
    </StatusLabel>
  ) : null;
}

function MappingView({ mapping }: { mapping: AccountMapping }) {
  const { label, hint } = codeText[mapping.code];
  return (
    <Form aria-label={label} className={styles.row}>
      <div className={styles.name}>{label}</div>
      <div className={styles.value}>
        {mapping.account === null ? (
          <Unmapped mapping={mapping} />
        ) : (
          <CutText whole={accountLabel(mapping.account)}>{accountLabel(mapping.account)}</CutText>
        )}
        {mapping.account !== null && mapping.locked && (
          <StatusLabel Icon={LockSimpleIcon} tone="voided">
            {text.locked}
          </StatusLabel>
        )}
      </div>
      <div className={styles.note}>{mapping.locked ? text.lockedHint(label) : hint}</div>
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
      aria-label={label}
      className={styles.row}
      onFinish={() => {
        if (chosen !== null) {
          onSave(chosen);
        }
      }}
    >
      <label className={styles.name} htmlFor={id}>
        {label}
      </label>
      <SelectInput
        id={id}
        className={styles.choice ?? ''}
        placeholder={text.placeholder}
        value={chosen}
        onChange={onChoose}
        notFoundContent={text.noCandidates}
        options={mapping.candidates.map((account) => ({
          value: account.id,
          label: accountLabel(account),
        }))}
      />
      <div className={styles.note}>
        <Unmapped mapping={mapping} />
        <span>{hint}</span>
      </div>
      {/* One per mapping, so none is the page's primary action. */}
      <Button
        className={styles.action ?? ''}
        htmlType="submit"
        aria-label={text.submitRow(label)}
        loading={saving}
        disabled={chosen === null || chosen === mapping.account?.id}
      >
        {text.submit}
      </Button>
    </Form>
  );
}
