import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Button } from 'antd';
import { useRef, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { useArrivalNotice } from '../hooks/useSaveOutcome';
import { PermissionDeniedError } from '../lib/api/errors';
import type { MasterValues } from '../lib/masterRecords';
import { can } from '../lib/permissions';
import type { Destination } from '../lib/sourceDocuments';
import { ButtonLink } from './ButtonLink';
import { Forbidden } from './Forbidden';
import {
  type ListedRecord,
  MasterList,
  type MasterListDeclaration,
  type MasterListProps,
  type MasterListText,
} from './MasterList';
import {
  type MasterDialogText,
  type MasterForm,
  type MasterRecord,
  MasterRecordDialog,
} from './MasterRecordDialog';
import { RequirePermission } from './RequirePermission';
import { SuccessAnnouncement, SuccessMessage } from './SuccessMessage';

/** The texts of a master's list and of its dialog. */
export interface MasterRecordText extends MasterDialogText, MasterListText {
  saved: string;
}

/** What a master page with a dialog declares; the module holds the list and the dialogs. */
export interface MasterRecordDeclaration<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record = Record,
>
  extends MasterForm<Record, Values, Create, Update, Added>, MasterListDeclaration<Record> {
  text: MasterRecordText;
}

interface MasterRecordPageProps<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record,
> extends Pick<MasterListProps<Record>, 'search' | 'onSearch' | 'query' | 'notice'> {
  master: MasterRecordDeclaration<Record, Values, Create, Update, Added>;
}

/** The page of one master: its list with search and status filter, and its dialogs. */
export function MasterRecordPage<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record = Record,
>(props: MasterRecordPageProps<Record, Values, Create, Update, Added>) {
  const read = `${props.master.permissions}.read` as const;
  return (
    <RequirePermission permission={read}>
      <DialogMaster {...props} />
    </RequirePermission>
  );
}

/** Which record the dialog is open for: a new one, or an existing one. */
type Dialog<Record> = { mode: 'create' } | { mode: 'edit'; record: Record };

/** What a save revealed and is still being shown, with the button that opened it. */
interface Revealed<Added> {
  record: Added;
  opener: HTMLElement;
}

function DialogMaster<
  Record extends MasterRecord,
  Values extends MasterValues,
  Create,
  Update,
  Added extends Record,
>({
  master,
  notice,
  query,
  ...list
}: MasterRecordPageProps<Record, Values, Create, Update, Added>) {
  const { text } = master;
  const me = useMe();
  const [dialog, setDialog] = useState<Dialog<Record> | null>(null);
  const [saved, setSaved] = useState(false);
  const [revealed, setRevealed] = useState<Revealed<Added> | null>(null);
  // Where the focus goes back once what a save revealed has been shown.
  const openedBy = useRef<HTMLElement | null>(null);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }

  const open = (next: Dialog<Record>, opener: HTMLElement) => {
    openedBy.current = opener;
    // A click on a row leaves the focus where it was: the dialog gives it back to what is focused.
    opener.focus();
    setSaved(false);
    setDialog(next);
  };
  const editable = master.toUpdate !== undefined && can(me.data, `${master.permissions}.update`);

  return (
    <>
      <MasterList
        {...list}
        query={query}
        master={master}
        add={
          can(me.data, `${master.permissions}.create`) && (
            <Button
              type="primary"
              icon={<PlusIcon aria-hidden />}
              onClick={(event) => {
                open({ mode: 'create' }, event.currentTarget);
              }}
            >
              {text.add}
            </Button>
          )
        }
        open={
          editable
            ? (record, opener) => {
                open({ mode: 'edit', record }, opener);
              }
            : undefined
        }
        notice={
          <>
            <SuccessAnnouncement message={saved ? text.saved : undefined} />
            {notice}
          </>
        }
      />
      {dialog !== null && (
        <MasterRecordDialog
          key={dialog.mode === 'edit' ? dialog.record.id : 'new'}
          form={master}
          record={
            dialog.mode === 'edit'
              ? (query.data?.items.find(({ id }) => id === dialog.record.id) ?? dialog.record)
              : undefined
          }
          onClose={() => {
            setDialog(null);
          }}
          onSaved={(record) => {
            // Only the dialog that saved: one discarded while it saved may have been followed
            // by another, with input of its own.
            setDialog((current) => (current === dialog ? null : current));
            if (
              master.AfterSave !== undefined &&
              record !== undefined &&
              openedBy.current !== null
            ) {
              setRevealed({ record, opener: openedBy.current });
            } else {
              setSaved(true);
            }
          }}
        />
      )}
      {revealed !== null && master.AfterSave !== undefined && (
        <master.AfterSave
          revealed={revealed.record}
          opener={revealed.opener}
          onClose={() => {
            setRevealed(null);
            setSaved(true);
          }}
        />
      )}
    </>
  );
}

/** The pages a master has of its own, in place of a dialog. */
export interface MasterPages<Record> {
  create: Destination;
  record: (record: Record) => Destination;
}

interface PagedMasterListProps<Record extends ListedRecord> extends Pick<
  MasterListProps<Record>,
  'search' | 'onSearch' | 'query'
> {
  master: MasterListDeclaration<Record>;
  pages: MasterPages<Record>;
}

/** The list of a master whose records are added and changed on pages of their own. */
export function PagedMasterList<Record extends ListedRecord>(props: PagedMasterListProps<Record>) {
  return (
    <RequirePermission permission={`${props.master.permissions}.read`}>
      <PagedList {...props} />
    </RequirePermission>
  );
}

function PagedList<Record extends ListedRecord>({
  master,
  pages,
  search,
  ...list
}: PagedMasterListProps<Record>) {
  const me = useMe();
  const { notice } = useArrivalNotice();
  if (list.query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }
  // What the record's page leads back to: this list as it is filtered now.
  const state = { listSearch: search };
  return (
    <MasterList
      {...list}
      search={search}
      master={master}
      add={
        can(me.data, `${master.permissions}.create`) && (
          <ButtonLink primary icon={<PlusIcon aria-hidden />} {...pages.create} state={state}>
            {master.text.add}
          </ButtonLink>
        )
      }
      detail={
        can(me.data, `${master.permissions}.update`)
          ? (record) => ({ ...pages.record(record), state })
          : undefined
      }
      notice={notice !== undefined && <SuccessMessage message={notice} />}
    />
  );
}
