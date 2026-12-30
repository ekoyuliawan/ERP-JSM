import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Button, Form } from 'antd';

import type { AccountMapping, AccountMappingCode, AccountRef } from '../lib/api/client';
import { messages } from '../lib/messages';
import { CutText } from './CutText';
import { SelectInput } from './SelectInput';
import { StatusLabel } from './StatusLabel';
import styles from './AccountMappingRows.module.css';
import { refLabel } from '../lib/messages/shared';

const text = messages.accountMappings;
const codeText: Record<AccountMappingCode, { label: string; hint: string }> = text.codes;

/** The column heads over the mappings, which each row's isian and buttons already name. */
export function MappingHead() {
  return (
    <div className={styles.head} aria-hidden>
      <span>{text.mappingColumn}</span>
      <span>{text.accountColumn}</span>
      <span>{text.noteColumn}</span>
    </div>
  );
}

function accountLabel({ code, name }: AccountRef): string {
  return refLabel(code, name);
}

function Unmapped({ mapping }: { mapping: AccountMapping }) {
  return mapping.account === null ? (
    <StatusLabel Icon={WarningIcon} tone="attention">
      {text.unmapped}
    </StatusLabel>
  ) : null;
}

/** A mapping that can only be read. */
export function MappingView({ mapping }: { mapping: AccountMapping }) {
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

/** A mapping chosen and saved on its own row. */
export function MappingEditor({ mapping, chosen, onChoose, saving, onSave }: MappingEditorProps) {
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
