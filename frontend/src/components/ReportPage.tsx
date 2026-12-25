import { theme, Typography } from 'antd';
import type { ReactNode } from 'react';

import { useLoadFailure } from '../hooks/useLoadFailure';
import { messages } from '../lib/messages';
import { FilterRow } from './FilterRow';
import { LoadFailed } from './LoadFailed';
import type { FailableQuery } from './LoadedContent';
import { Page } from './Page';

interface ReportPageProps {
  title: string;
  /** Excel and Cetak. */
  actions: ReactNode;
  filters: ReactNode;
  /** The choices of the filters, when they come from the server. */
  options?: FailableQuery | undefined;
  /** What the figures need to be read with. */
  note?: string;
  /** Its warnings and its table. */
  children: ReactNode;
}

/**
 * A report: its title with Excel and Cetak, then its filters, its note and what it reports, in the
 * same places on every report.
 */
export function ReportPage({ title, actions, filters, options, note, children }: ReportPageProps) {
  return (
    <Page title={title} actions={actions}>
      <FilterRow>{filters}</FilterRow>
      {options !== undefined && <OptionsFailed options={options} />}
      {note !== undefined && <Typography.Paragraph type="secondary">{note}</Typography.Paragraph>}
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
        style={{ marginBottom: token.marginMD }}
      />
    )
  );
}
