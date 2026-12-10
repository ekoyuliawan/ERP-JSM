import { LogoutOutlined, UserOutlined } from '@ant-design/icons';
import { Outlet, useNavigate } from '@tanstack/react-router';
import { Button, Dropdown, Flex, Layout, Spin, Typography, theme } from 'antd';

import { useLogout, useMe } from '../hooks/useAuth';
import { messages } from '../lib/messages';

export function AppShell() {
  const { token } = theme.useToken();
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  if (me.data === undefined) {
    return (
      <Flex justify="center" align="center" style={{ minHeight: '100vh' }}>
        <Spin />
      </Flex>
    );
  }

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        void navigate({ to: '/login' });
      },
    });
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: token.colorBgContainer,
        }}
      >
        <Typography.Text strong>{messages.appName}</Typography.Text>
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              {
                key: 'logout',
                icon: <LogoutOutlined />,
                label: messages.auth.logout,
                onClick: handleLogout,
              },
            ],
          }}
        >
          <Button type="text" icon={<UserOutlined />}>
            {me.data.email}
          </Button>
        </Dropdown>
      </Layout.Header>
      <Layout.Content style={{ padding: token.paddingLG }}>
        <Outlet />
      </Layout.Content>
    </Layout>
  );
}
