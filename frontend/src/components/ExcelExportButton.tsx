import { FileExcelOutlined } from '@ant-design/icons';
import { useMutation } from '@tanstack/react-query';
import { Button, Flex, Typography } from 'antd';

import type { ReportFile } from '../hooks/useReportExports';
import { ServerValidationError } from '../lib/api/errors';
import { saveFile } from '../lib/download';
import { messages } from '../lib/messages';

const text = messages.reports;

interface ExcelExportButtonProps {
  /** Asks the server for the file of what the page shows. */
  download: () => Promise<ReportFile>;
  disabled: boolean;
}

/** Downloads the report on the page as an xlsx the server builds. */
export function ExcelExportButton({ download, disabled }: ExcelExportButtonProps) {
  const exported = useMutation({
    mutationFn: download,
    onSuccess: ({ blob, filename }) => {
      saveFile(blob, filename);
    },
  });
  // The server explains a range it cannot export, such as one past Excel's row limit.
  const reason =
    exported.error instanceof ServerValidationError
      ? exported.error.fields.map((f) => f.message).join('; ')
      : '';
  return (
    <Flex align="center" gap="small">
      {exported.isError && (
        <Typography.Text type="danger">
          {reason === '' ? text.exportFailed : text.exportRejected(reason)}
        </Typography.Text>
      )}
      <Button
        icon={<FileExcelOutlined aria-hidden />}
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
