import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Alert, Card, Descriptions, Flex } from 'antd';

import { FormColumn } from '../components/FormColumn';
import { LoadedData } from '../components/LoadedContent';
import { Page } from '../components/Page';
import { StatusLabel } from '../components/StatusLabel';
import { useHealth } from '../hooks/useHealth';
import type { Health } from '../lib/api/client';
import { messages } from '../lib/messages';

interface HealthStatusProps {
  status: Health['status'];
  testId: string;
}

function HealthStatus({ status, testId }: HealthStatusProps) {
  const healthy = status === 'ok';
  return (
    <span data-testid={testId}>
      <StatusLabel
        Icon={healthy ? CheckCircleIcon : WarningCircleIcon}
        tone={healthy ? 'posted' : 'attention'}
        solid
      >
        {messages.health.statusLabel[status]}
      </StatusLabel>
    </span>
  );
}

function Status({ status, database }: Health) {
  const healthy = status === 'ok' && database === 'ok';
  return (
    <Flex vertical gap="middle">
      <Alert
        type={healthy ? 'success' : 'error'}
        showIcon
        title={healthy ? messages.health.healthy : messages.health.unhealthy}
      />
      {/* Bordered, so the names and what they say stand in two columns. */}
      <Descriptions bordered column={1} size="small">
        <Descriptions.Item label={messages.health.applicationLabel}>
          <HealthStatus status={status} testId="health-application" />
        </Descriptions.Item>
        <Descriptions.Item label={messages.health.databaseLabel}>
          <HealthStatus status={database} testId="health-database" />
        </Descriptions.Item>
      </Descriptions>
    </Flex>
  );
}

export function HealthPage() {
  const health = useHealth();
  return (
    <Page title={messages.health.title} paper={false}>
      <Card>
        <FormColumn>
          <LoadedData message={messages.health.unreachable} query={health}>
            {(data) => <Status {...data} />}
          </LoadedData>
        </FormColumn>
      </Card>
    </Page>
  );
}
