import { Alert, Card, Descriptions, Spin, Tag } from 'antd';

import { useHealth } from '../hooks/useHealth';
import type { Health } from '../lib/api/client';
import { messages } from '../lib/messages';

function StatusTag({ status, testId }: { status: Health['status']; testId: string }) {
  return (
    <Tag color={status === 'ok' ? 'success' : 'error'} data-testid={testId}>
      {messages.health.statusLabel[status]}
    </Tag>
  );
}

export function HealthPage() {
  const health = useHealth();

  if (health.isPending) {
    return <Spin />;
  }
  if (health.isError) {
    return <Alert type="error" showIcon title={messages.health.unreachable} />;
  }

  const healthy = health.data.status === 'ok';
  return (
    <Card title={messages.health.title}>
      <Alert
        type={healthy ? 'success' : 'error'}
        showIcon
        title={healthy ? messages.health.healthy : messages.health.unhealthy}
      />
      <Descriptions column={1} style={{ marginTop: 16 }}>
        <Descriptions.Item label={messages.health.applicationLabel}>
          <StatusTag status={health.data.status} testId="health-application" />
        </Descriptions.Item>
        <Descriptions.Item label={messages.health.databaseLabel}>
          <StatusTag status={health.data.database} testId="health-database" />
        </Descriptions.Item>
      </Descriptions>
    </Card>
  );
}
