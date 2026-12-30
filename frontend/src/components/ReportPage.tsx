import { theme, Typography } from 'antd';
import type { ReactNode } from 'react';

import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { messages } from '../lib/messages';
import { FilterRow } from './FilterRow';
import { LoadFailed } from './LoadFailed';
import type { FailableQuery } from './LoadedContent';
import { Page } from './Page';
import { PrintedChoices } from './PrintedChoices';
import styles from './ReportPage.module.css';

interface ReportPageProps {
  title: string;
  /** What the figures are of and in which money, beside the title. */
  subtitle?: string | undefined;
  /** Excel and Cetak. */
  actions: ReactNode;
  filters: ReactNode;
  /** The choices of the filters, when they come from the server. */
  options?: FailableQuery | undefined;
  /** What the figures need to be read with. */
  note?: string;
  /** The choices set, which paper says under the title in place of the isian. */
  choices?: readonly (string | false | undefined)[];
  /** Its warnings and its table, which take what the window leaves. */
  children: ReactNode;
}

/**
 * A report, as tall as the window: its title with what it is of, Excel and Cetak, then its filters
 * in one row, its note, and what it reports, in the same places on every report.
 */
export function ReportPage({
  title,
  subtitle,
  actions,
  filters,
  options,
  note,
  choices = [],
  children,
}: ReportPageProps) {
  usePageHelp(messages.help.report);
  return (
    <Page fill title={title} actions={actions} {...(subtitle !== undefined && { note: subtitle })}>
      <div className={styles.bar}>
        <FilterRow flush>{filters}</FilterRow>
        {options !== undefined && <OptionsFailed options={options} />}
        {note !== undefined && (
          <Typography.Text type="secondary" className={styles.help ?? ''}>
            {note}
          </Typography.Text>
        )}
      </div>
      <PrintedChoices choices={choices} />
      {children}
    </Page>
  );
}

function OptionsFailed({ options }: { options: NonNullable<ReportPageProps['options']> }) {
  const { token } = theme.useToken();
  const failed = useLoadFailure(options) !== null;
  return (
    failed && (
      <LoadFailed
        message={messages.reports.optionsFailed}
        retry={[options]}
        style={{ marginBottom: token.marginXS }}
      />
    )
  );
}
