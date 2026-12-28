import { Link } from '@tanstack/react-router';

import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { homePage, modulesFor } from '../lib/navigation';
import { pictureWeight } from '../theme';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';

/** For a User Beranda has no figure for: the ways to every page they may open. */
export function HomeLinks({ me }: { me: Me }) {
  return (
    <HomeSection title={messages.home.pages} Icon={homePage.Icon}>
      {modulesFor(me).map((module) => (
        <div key={module.label}>
          <h3 className={styles.module}>{module.label}</h3>
          <ul className={styles.links}>
            {module.pages.map((page) => (
              <li key={page.label}>
                <Link {...page.to} className={styles.link}>
                  <page.Icon aria-hidden weight={pictureWeight} />
                  {page.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </HomeSection>
  );
}
