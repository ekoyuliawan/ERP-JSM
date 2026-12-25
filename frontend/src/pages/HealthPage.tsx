import { Alert, Descriptions, Flex, Spin, Tag } from 'antd';

import { LoadedContent } from '../components/LoadedContent';
import { Page } from '../components/Page';
import { useHealth } from '../hooks/useHealth';
import type { Health } from '../lib/api/client';
import { messages } from '../lib/messages';

interface StatusTagProps {
  status: Health['status'];
  testId: string;
}

function StatusTag({ status, testId }: StatusTagProps) {
  return (
    <Tag color={status === 'ok' ? 'success' : 'error'} data-testid={testId}>
      {messages.health.statusLabel[status]}
    </Tag>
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
      <Descriptions column={1}>
        <Descriptions.Item label={messages.health.applicationLabel}>
          <StatusTag status={status} testId="health-application" />
        </Descriptions.Item>
        <Descriptions.Item label={messages.health.databaseLabel}>
          <StatusTag status={database} testId="health-database" />
        </Descriptions.Item>
      </Descriptions>
    </Flex>
  );
}

export function HealthPage() {
  const health = useHealth();
  return (
    <Page title={messages.health.title}>
      <LoadedContent message={messages.health.unreachable} query={health}>
        {() => (health.data === undefined ? <Spin /> : <Status {...health.data} />)}
      </LoadedContent>
    </Page>
  );
}
