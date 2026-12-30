import { Card, ConfigProvider, theme } from 'antd';
import type { ReactNode } from 'react';

import { tabTitle } from '../lib/navigation';
import { signInTheme } from '../theme';
import { SignInBrand } from './SignInBrand';
import styles from './SignInFrame.module.css';

interface SignInFrameProps {
  title: string;
  children: ReactNode;
}

/**
 * The screen before there is a Session: the company's mark on purple, and a sheet of paper beside
 * it, or under it where the window is narrow.
 */
export function SignInFrame({ title, children }: SignInFrameProps) {
  const { token } = theme.useToken();
  return (
    <>
      <title>{tabTitle(title)}</title>
      <main className={styles.frame}>
        <div className={styles.mark}>
          <SignInBrand />
        </div>
        <div className={styles.side}>
          <div className={styles.room}>
            <Card
              rootClassName={styles.sheet ?? ''}
              styles={{ body: { padding: token.paddingXL } }}
            >
              <h1 className={styles.title}>{title}</h1>
              <ConfigProvider theme={signInTheme}>{children}</ConfigProvider>
            </Card>
          </div>
        </div>
      </main>
    </>
  );
}
