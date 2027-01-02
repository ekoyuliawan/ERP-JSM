import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Input, Modal, Typography } from 'antd';
import { type KeyboardEvent, useCallback, useId, useRef, useState } from 'react';

import { fewestSearched, useDocumentSearch } from '../hooks/useDocumentSearch';
import { useFocusOnMount } from '../hooks/useFocusOnMount';
import type { Me } from '../lib/api/client';
import { type Entry, listsToTry, startingSections, typedSections } from '../lib/commandSearch';
import { messages } from '../lib/messages';
import type { NavModule } from '../lib/navigation';
import { readRecentlyOpened } from '../lib/recentlyOpened';
import { canSearchDocuments, searchedFor } from '../lib/searchKinds';
import type { Destination } from '../lib/sourceDocuments';
import { Amount } from './Amount';
import styles from './CommandSearch.module.css';
import { KeyHints } from './KeyHints';

const text = messages.search;

interface Props {
  open: boolean;
  /** The catalogue the User may see. */
  modules: readonly NavModule[];
  me: Me | undefined;
  onClose: () => void;
  /**
   * Told once the search is gone and the focus is back where it was, with the place chosen, if
   * one was.
   */
  onClosed: (chosen: Destination | undefined) => void;
}

/**
 * The search of Ctrl K: a document, a Pelanggan or a Vendor, a page, or a new document, chosen
 * with the arrows and Enter.
 */
export function CommandSearch({ open, modules, me, onClose, onClosed }: Props) {
  const chosen = useRef<Destination>(undefined);
  return (
    <Modal
      open={open}
      title={text.title}
      width={680}
      closable={false}
      footer={null}
      destroyOnHidden
      classNames={{ container: styles.window ?? '', header: styles.heading ?? '' }}
      onCancel={onClose}
      afterClose={() => {
        const to = chosen.current;
        chosen.current = undefined;
        onClosed(to);
      }}
    >
      {me !== undefined && (
        <Finder
          modules={modules}
          me={me}
          onChoose={(to) => {
            chosen.current = to;
            onClose();
          }}
        />
      )}
    </Modal>
  );
}

/** The words of `option` that its row cuts short, whole. */
function cutWords(option: HTMLElement): string {
  return [...option.querySelectorAll<HTMLElement>('[data-words]')]
    .filter((words) => words.scrollWidth > words.clientWidth)
    .map((words) => words.textContent)
    .join(' · ');
}

/** `value` with the word searched marked in it. */
function Marked({ value, word }: { value: string; word: string }) {
  const at = word === '' ? -1 : value.toLowerCase().indexOf(word.toLowerCase());
  if (at === -1) {
    return value;
  }
  return (
    <>
      {value.slice(0, at)}
      <mark className={styles.mark}>{value.slice(at, at + word.length)}</mark>
      {value.slice(at + word.length)}
    </>
  );
}

function Finder({
  modules,
  me,
  onChoose,
}: {
  modules: readonly NavModule[];
  me: Me;
  onChoose: (to: Destination) => void;
}) {
  const [query, setQuery] = useState('');
  // What the User pointed at; the first entry until then.
  const [pointed, setPointed] = useState<string>();
  const [recent] = useState(() => readRecentlyOpened(me.id));
  const id = useId();
  const fieldRef = useFocusOnMount();
  const word = query.trim();
  const searchable = canSearchDocuments(me);
  const search = useDocumentSearch(word, searchable);
  const lookedIn = searchedFor(me);

  let sections = word === '' ? startingSections(modules, recent) : [];
  if (word !== '') {
    sections = typedSections(modules, me, word, search);
  }
  const nothing = word !== '' && sections.length === 0 && !search.searching && !search.failed;
  if (nothing && search.results !== undefined) {
    sections = listsToTry(me);
  }
  const entries = sections.flatMap((section) => section.entries);
  const active = Math.max(
    entries.findIndex((entry) => entry.key === pointed),
    0,
  );
  const optionId = (index: number) => `${id}-option-${String(index)}`;

  // What the chosen entry's row cuts short, said whole at the foot.
  const [whole, setWhole] = useState('');
  const reveal = useCallback((element: HTMLElement | null) => {
    if (element === null) {
      return;
    }
    element.scrollIntoView({ block: 'nearest' });
    setWhole(cutWords(element));
    return () => {
      setWhole('');
    };
  }, []);

  const choose = (entry: Entry) => {
    if (entry.to === undefined) {
      search.retry();
    } else {
      onChoose(entry.to);
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      setPointed(entries[(active + step + entries.length) % entries.length]?.key);
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      // The focus is back in a field before the key is done: it must not be typed there too.
      event.preventDefault();
      const entry = entries[active];
      if (entry !== undefined) {
        choose(entry);
      }
    }
  };

  const found = search.results;
  const announced =
    found !== undefined && found.documents.length + found.parties.length > 0
      ? text.found(found.documents.length + found.parties.length)
      : undefined;

  return (
    <>
      <Input
        ref={fieldRef}
        size="large"
        variant="borderless"
        className={styles.field ?? ''}
        prefix={<MagnifyingGlassIcon aria-hidden />}
        suffix={<Typography.Text keyboard>{text.escape}</Typography.Text>}
        role="combobox"
        aria-label={text.title}
        aria-expanded
        aria-autocomplete="list"
        aria-controls={`${id}-list`}
        aria-activedescendant={entries.length > 0 ? optionId(active) : undefined}
        placeholder={text.placeholder}
        maxLength={100}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPointed(undefined);
        }}
        onKeyDown={handleKeyDown}
      />
      <div className={styles.body}>
        {nothing && (
          <div aria-hidden className={styles.none}>
            <strong>{text.none(word)}</strong>
            <div className={styles.note}>
              {word.length < fewestSearched
                ? searchable && text.tooShort
                : searchable && text.searched(lookedIn.documents, lookedIn.parties)}
            </div>
          </div>
        )}
        {/* It scrolls, so it is a Tab stop of its own, where the arrows work as in the field. */}
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label={text.title}
          aria-activedescendant={entries.length > 0 ? optionId(active) : undefined}
          tabIndex={entries.length > 0 ? 0 : -1}
          className={styles.results}
          onKeyDown={handleKeyDown}
        >
          {sections.map((section) => (
            <div
              key={section.id}
              role="group"
              {...(section.title !== undefined && { 'aria-labelledby': `${id}-${section.id}` })}
            >
              {section.title !== undefined && (
                <div id={`${id}-${section.id}`} role="presentation" className={styles.group}>
                  {section.title}
                </div>
              )}
              {section.entries.map((entry) => {
                const index = entries.indexOf(entry);
                const selected = index === active;
                return (
                  <div
                    key={entry.key}
                    id={optionId(index)}
                    ref={selected ? reveal : undefined}
                    role="option"
                    aria-selected={selected}
                    className={
                      entry.link === true
                        ? `${styles.option ?? ''} ${styles.link ?? ''}`
                        : styles.option
                    }
                    // The focus stays in the field.
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onMouseMove={() => {
                      setPointed(entry.key);
                    }}
                    onClick={() => {
                      choose(entry);
                    }}
                  >
                    <entry.icon aria-hidden className={styles.icon} />
                    <span className={styles.words}>
                      <span className={styles.label} data-words>
                        <Marked value={entry.label} word={word} />
                      </span>
                      {entry.detail !== undefined && (
                        <>
                          {/* Without it the name read out runs the two words together. */}{' '}
                          <span className={styles.detail} data-words>
                            <Marked value={entry.detail} word={word} />
                          </span>
                        </>
                      )}
                    </span>
                    {entry.date !== undefined && (
                      <>
                        {' '}
                        <span className={styles.date}>{entry.date}</span>
                      </>
                    )}
                    {entry.amount !== undefined && (
                      <>
                        {' '}
                        <span className={styles.amount}>
                          <Amount shown={entry.amount} struck={entry.struck === true} />
                        </span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div role="status" className={styles.status}>
          {search.searching && text.searching}
          {/* The group of the retry says it on screen. */}
          {search.failed && <span className={styles.spoken}>{text.failed}</span>}
          {nothing && <span className={styles.spoken}>{text.none(word)}</span>}
          {!search.searching && announced !== undefined && (
            <span className={styles.spoken}>{announced}</span>
          )}
        </div>
      </div>
      <div className={styles.foot}>
        <KeyHints
          hints={[
            { keys: '↑ ↓', does: text.choose },
            { keys: 'Enter', does: text.open },
          ]}
        />
        {/* For the eye: the option itself is read out whole. Its room is kept while it is empty. */}
        <div aria-hidden className={styles.whole} data-whole-words>
          {whole}
        </div>
      </div>
    </>
  );
}
