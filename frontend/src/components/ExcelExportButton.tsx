import { FileXlsIcon } from '@phosphor-icons/react/dist/csr/FileXls';
import { Button, Flex, Typography } from 'antd';

import { type ReportFile, useExcelExport } from '../hooks/useReportExports';
import {
  PermissionDeniedError,
  ReceivableSubledgerMismatchError,
  ServerValidationError,
} from '../lib/api/errors';
import { messages } from '../lib/messages';
import { receivableMismatchMessage } from '../lib/receivableMismatch';

const text = messages.reports;

/** Why the server refused the file, as far as the User can act on it; "" for any other failure. */
function refusal(error: Error | null): string {
  if (error instanceof ServerValidationError) {
    return error.fields.map((f) => f.message).join('; ');
  }
  if (error instanceof ReceivableSubledgerMismatchError) {
    return receivableMismatchMessage(error.mismatch);
  }
  if (error instanceof PermissionDeniedError) {
    return messages.noPermission;
  }
  return '';
}

interface ExcelExportButtonProps {
  /** Asks the server for the file of what the page shows. */
  download: () => Promise<ReportFile>;
  disabled: boolean;
}

/** Downloads the report on the page as an xlsx the server builds. */
export function ExcelExportButton({ download, disabled }: ExcelExportButtonProps) {
  const exported = useExcelExport(download);
  // The server explains what it cannot export, such as a range past Excel's row limit.
  const reason = refusal(exported.error);
  return (
    <Flex align="center" gap="small">
      {exported.isError && (
        <Typography.Text type="danger">
          {reason === '' ? text.exportFailed : text.exportRejected(reason)}
        </Typography.Text>
      )}
      <Button
        icon={<FileXlsIcon aria-hidden />}
        loading={exported.isPending}
        disabled={disabled}
        onClick={() => {
          exported.mutate();
        }}
      >
        {text.exportExcel}
      </Button>
    </Flex>
  );
}
