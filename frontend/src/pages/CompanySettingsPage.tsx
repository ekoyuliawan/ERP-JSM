import { Alert, Card, Flex, Form, Input, Spin, Typography } from 'antd';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { PermissionDeniedError, useCompanySettings } from '../hooks/useCompanySettings';
import type { CompanySettings } from '../lib/api/client';
import { messages } from '../lib/messages';

const text = messages.companySettings;
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' });

export function CompanySettingsPage() {
  return (
    <RequirePermission permission="company_settings.read">
      <CompanySettingsContent />
    </RequirePermission>
  );
}

function CompanySettingsContent() {
  const query = useCompanySettings();
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={text.loadFailed} />;
  }
  if (query.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }
  return <CompanySettingsForm settings={query.data} />;
}

function lastChange(settings: CompanySettings): string {
  const at = dateTimeFormat.format(new Date(settings.updated_at));
  return settings.updated_by === undefined
    ? text.provisionedAt(at)
    : text.updatedBy(at, settings.updated_by.email);
}

// Read-only until editing ships; for a User holding only company_settings.read it stays so.
function CompanySettingsForm({ settings }: { settings: CompanySettings }) {
  return (
    <Card title={text.title}>
      <Form layout="vertical" disabled aria-label={text.title}>
        <Form.Item label={text.legalNameLabel} htmlFor="company-legal-name">
          <Input id="company-legal-name" value={settings.legal_name} />
        </Form.Item>
        <Form.Item label={text.npwpLabel} htmlFor="company-npwp">
          <Input id="company-npwp" value={settings.npwp} />
        </Form.Item>
        <Form.Item label={text.nitkuLabel} htmlFor="company-nitku">
          <Input id="company-nitku" value={settings.nitku ?? ''} />
        </Form.Item>
        <Form.Item label={text.addressLabel} htmlFor="company-address">
          <Input.TextArea id="company-address" value={settings.address} autoSize />
        </Form.Item>
        <Form.Item
          label={text.baseCurrencyLabel}
          htmlFor="company-base-currency"
          extra={text.baseCurrencyHelp}
        >
          <Input id="company-base-currency" value={settings.base_currency_code} readOnly />
        </Form.Item>
      </Form>
      <Typography.Text type="secondary">{lastChange(settings)}</Typography.Text>
    </Card>
  );
}
