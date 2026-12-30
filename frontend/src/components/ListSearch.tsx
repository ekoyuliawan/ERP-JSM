import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Input, Typography } from 'antd';

import { useScreenShortcuts } from '../hooks/useScreenShortcuts';
import { useSearchDraft } from '../hooks/useSearchDraft';
import { useSlashKey } from '../hooks/useSlashKey';
import { messages } from '../lib/messages';
import { searchListShortcuts } from '../lib/shortcuts';
import styles from './ListSearch.module.css';

/** What a list is searched by: the word in its address, and how it is changed there. */
export interface ListSearchControl {
  word: string;
  onSearch: (word: string) => void;
}

interface ListSearchProps extends ListSearchControl {
  id: string;
  /** The name of the list searched. */
  list: string;
  /** What stands in the empty box, for a list that is not searched across dates. */
  placeholder?: string;
  /** What the box is called, for a list whose own words say it. */
  label?: string;
  /** False where the word is searched only on Enter. */
  live?: boolean;
}

/** The search of a list, beside its title, which "/" moves to (#528). */
export function ListSearch({
  id,
  list,
  placeholder = messages.documentList.searchPlaceholder,
  label = messages.documentList.searchLabel(list),
  live = true,
  word,
  onSearch,
}: ListSearchProps) {
  const { draft, type, send } = useSearchDraft(word, onSearch, live);
  useSlashKey(id);
  useScreenShortcuts(searchListShortcuts);
  return (
    <Input
      id={id}
      type="search"
      className={styles.search ?? ''}
      aria-label={label}
      aria-keyshortcuts="/"
      placeholder={placeholder}
      maxLength={100}
      autoComplete="off"
      allowClear
      prefix={<MagnifyingGlassIcon aria-hidden />}
      suffix={
        <Typography.Text keyboard aria-hidden>
          /
        </Typography.Text>
      }
      value={draft}
      onChange={(event) => {
        // Cleared by its button, which is not typing: searched at once.
        if (event.target.value === '' && event.type === 'click') {
          send('');
        } else {
          type(event.target.value);
        }
      }}
      onPressEnter={() => {
        send(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && draft !== '') {
          event.preventDefault();
          send('');
        }
        // From the word to what it found: the arrows go on from row to row there.
        if (event.key === 'ArrowDown') {
          const first = event.currentTarget
            .closest('main')
            ?.querySelector<HTMLElement>('tbody [data-row-stop]');
          if (first) {
            event.preventDefault();
            first.focus();
          }
        }
      }}
    />
  );
}
