import { Button, Typography } from 'antd';
import {
  type ComponentProps,
  createContext,
  Fragment,
  type ReactNode,
  useContext,
  useState,
} from 'react';

import { useReport } from '../hooks/useReport';
import { PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { Forbidden } from './Forbidden';
import { FormBar } from './FormBar';
import { type FailableQuery, LoadedContent } from './LoadedContent';
import { ContentOutline } from './LoadOutline';
import { Page } from './Page';
import { ReloadableConflict } from './ReloadableConflict';
import { SaveErrors } from './SaveErrors';
import { SuccessMessage } from './SuccessMessage';

/** Tells the page whether its form holds something not saved, as its bar shows it. */
const ReportChanged = createContext<(changed: boolean) => void>(() => undefined);

interface SettingsPageProps<Settings> {
  title: string;
  text: { saved: string; conflict: string; loadFailed: string; saveFailed: string };
  query: FailableQuery & { data: Settings | undefined; isFetching: boolean };
  update: { isSuccess: boolean; error: Error | null; reset: () => void };
  /** Fields the form shows its own errors on. */
  fields: ComponentProps<typeof SaveErrors>['fields'];
  children: (settings: Settings) => ReactNode;
}

/**
 * A page of one record of settings, saved in place: what the save answered, above the form that
 * holds it. Muat ulang after someone else's change starts the form over from what it loaded.
 */
export function SettingsPage<Settings>({
  title,
  text,
  query,
  update,
  fields,
  children,
}: SettingsPageProps<Settings>) {
  // Counts the Muat ulang that went through.
  const [reloads, setReloads] = useState(0);
  const [changed, setChanged] = useState(false);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const reload = async () => {
    // A load that fails keeps what was entered, and the message with its button.
    const { isSuccess } = await query.refetch();
    if (isSuccess) {
      update.reset();
      setReloads((count) => count + 1);
    }
  };

  return (
    <Page title={title} paper={false}>
      <span data-no-buttons-on-paper hidden />
      {update.isSuccess && <SuccessMessage message={text.saved} />}
      {update.error instanceof VersionConflictError ? (
        <ReloadableConflict
          failure={update.error}
          message={text.conflict}
          reloading={query.isFetching}
          onReload={reload}
          losesInput={changed}
        />
      ) : (
        <SaveErrors
          error={update.error}
          fields={fields}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      )}
      <ReportChanged value={setChanged}>
        <LoadedContent fill message={text.loadFailed} query={query}>
          {() =>
            query.data === undefined ? (
              <ContentOutline />
            ) : (
              <Fragment key={reloads}>{children(query.data)}</Fragment>
            )
          }
        </LoadedContent>
      </ReportChanged>
    </Page>
  );
}

/** The bar at the foot of a settings form, its Simpan standing out once something is changed. */
export function SettingsSaveBar({
  changed,
  saving,
  submitLabel,
  errorCount = 0,
  submitCount,
}: {
  changed: boolean;
  saving: boolean;
  submitLabel: string;
  errorCount?: number;
  submitCount: number;
}) {
  useReport(changed, useContext(ReportChanged));
  return (
    <FormBar
      errorCount={errorCount}
      submitCount={submitCount}
      hints={
        <Typography.Text type="secondary">
          {changed ? messages.masterPage.changed : messages.masterPage.unchanged}
        </Typography.Text>
      }
      total={null}
    >
      <Button type={changed ? 'primary' : 'default'} htmlType="submit" loading={saving}>
        {submitLabel}
      </Button>
    </FormBar>
  );
}
