import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { Link } from '@tanstack/react-router';

import { useListAsLeft } from '../hooks/useReturnToRow';
import { formatWeekdayDate, today } from '../lib/dates';
import { messages } from '../lib/messages';
import type { findPage } from '../lib/navigation';
import styles from './PageTrail.module.css';

interface PageTrailProps {
  home: boolean;
  /** Undefined on a page the User may not open. */
  here: ReturnType<typeof findPage>;
  /** Opens the panel of the module; left out where the menu has none. */
  onOpenModule?: (label: string) => void;
}

/** Where the page stands: its module, then the list a form or detail belongs to; Beranda has today. */
export function PageTrail({ home, here, onOpenModule }: PageTrailProps) {
  const asLeft = useListAsLeft(here === undefined ? '' : String(here.page.to.to));
  if (home) {
    return <span className={styles.today}>{formatWeekdayDate(today())}</span>;
  }
  if (here === undefined) {
    return null;
  }
  const { label } = here.module;
  return (
    <nav aria-label={messages.nav.breadcrumb}>
      <ol className={styles.trail}>
        <li>
          {onOpenModule === undefined ? (
            <span className={styles.crumb}>{label}</span>
          ) : (
            <button
              type="button"
              className={styles.crumb}
              onClick={() => {
                onOpenModule(label);
              }}
            >
              {label}
              <CaretDownIcon aria-hidden size="1em" />
            </button>
          )}
        </li>
        {here.nested && (
          <li>
            <Link
              {...here.page.to}
              {...(asLeft !== undefined && { search: asLeft })}
              state={{ returning: true }}
              className={styles.crumb}
            >
              {here.page.label}
            </Link>
          </li>
        )}
      </ol>
    </nav>
  );
}
