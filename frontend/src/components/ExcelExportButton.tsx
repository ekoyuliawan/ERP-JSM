import { FileXlsIcon } from '@phosphor-icons/react/dist/csr/FileXls';
import { Button, Flex, Typography } from 'antd';

import { useExcelExport } from '../hooks/useReportExports';
import type { ReportFile } from '../lib/api/reportFile';
import { exportFailure } from '../lib/exportFailure';
import { messages } from '../lib/messages';

interface ExcelExportButtonProps {
  /** Asks the server for the file of what the page shows. */
  download: () => Promise<ReportFile>;
  disabled: boolean;
}

/** Downloads the report on the page as an xlsx the server builds. */
export function ExcelExportButton({ download, disabled }: ExcelExportButtonProps) {
  const exported = useExcelExport(download);
  return (
    <Flex align="center" gap="small">
      {/* The server explains what it cannot export, such as a range past Excel's row limit. */}
      {exported.isError && (
        <Typography.Text type="danger">{exportFailure(exported.error)}</Typography.Text>
      )}
      <Button
        icon={<FileXlsIcon aria-hidden />}
        loading={exported.isPending}
        disabled={disabled}
        onClick={() => {
          exported.mutate();
        }}
      >
        {messages.reports.exportExcel}
      </Button>
    </Flex>
  );
}
