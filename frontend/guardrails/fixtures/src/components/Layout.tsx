// Red fixture for the ui/* rules (guardrails/ui-rules.js); the unmarked lines are allowed.
import { Button, Flex, Input, Table } from 'antd';

interface Props {
  text: { title: string; remove: string };
  token: { marginSM: number; colorError: string };
}

export function Layout({ text, token }: Props) {
  return (
    <Flex gap={token.marginSM}>
      {/* want: ui/screen-text */}
      <h1>Faktur Penjualan</h1>
      <h2>{text.title}</h2>: —
      {/* want: ui/screen-text */}
      <Input placeholder="Cari" />
      <Input placeholder={text.title} type="search" />
      {/* want: ui/table-scroll */}
      <Table dataSource={[]} />
      <Table dataSource={[]} scroll={{ x: 'max-content' }} />
      {/* want: ui/named-button */}
      <Button>✕</Button>
      {/* want: ui/named-button */}
      <Button icon={<span />} />
      <Button aria-label={text.remove}>✕</Button>
      <Button icon={<span />}>{text.remove}</Button>
      {/* want: ui/token-values */}
      <Flex gap={8} />
      <Flex gap="small" />
      {/* want: ui/token-values */}
      <span style={{ marginBottom: 16 }} />
      {/* want: ui/token-values */}
      <span style={{ lineHeight: '32px' }} />
      {/* want: ui/token-values */}
      <span style={{ color: '#ff0000' }} />
      <span style={{ margin: 0, color: token.colorError, background: 'transparent', width: 240 }} />
    </Flex>
  );
}
