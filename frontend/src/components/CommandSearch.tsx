import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { Input, Modal } from 'antd';
import { type KeyboardEvent, useCallback, useId, useRef, useState } from 'react';

import { useFocusOnMount } from '../hooks/useFocusOnMount';
import { type Command, findCommands } from '../lib/commandSearch';
import { messages } from '../lib/messages';
import type { NavModule } from '../lib/navigation';
import type { Destination } from '../lib/sourceDocuments';
import { pictureWeight } from '../theme';
import styles from './CommandSearch.module.css';

const text = messages.search;

interface Props {
  open: boolean;
  /** The catalogue the User may see. */
  modules: readonly NavModule[];
  onClose: () => void;
  /**
   * Told once the search is gone and the focus is back where it was, with the page chosen, if
   * one was.
   */
  onClosed: (chosen: Destination | undefined) => void;
}

/** The search of Ctrl K: a page or a new document by name, chosen with the arrows and Enter. */
export function CommandSearch({ open, modules, onClose, onClosed }: Props) {
  const chosen = useRef<Destination>(undefined);
  return (
    <Modal
      open={open}
      title={text.title}
      closable={false}
      footer={null}
      destroyOnHidden
      onCancel={onClose}
      afterClose={() => {
        const to = chosen.current;
        chosen.current = undefined;
        onClosed(to);
      }}
    >
      <Finder
        modules={modules}
        onChoose={(command) => {
          chosen.current = command.to;
          onClose();
        }}
      />
    </Modal>
  );
}

function Finder({
  modules,
  onChoose,
}: {
  modules: readonly NavModule[];
  onChoose: (command: Command) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const fieldRef = useFocusOnMount();
  const found = findCommands(modules, query);
  const commands = [...found.pages, ...found.create];
  const groups = [
    { title: text.pages, entries: found.pages, from: 0 },
    { title: text.create, entries: found.create, from: found.pages.length },
  ].filter((group) => group.entries.length > 0);
  const optionId = (index: number) => `${id}-option-${String(index)}`;

  const reveal = useCallback((element: HTMLElement | null) => {
    element?.scrollIntoView({ block: 'nearest' });
  }, []);

  const handleKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      if (commands.length > 0) {
        setActive((active + step + commands.length) % commands.length);
      }
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      // The focus is back in a field before the key is done: it must not be typed there too.
      event.preventDefault();
      const command = commands[active];
      if (command !== undefined) {
        onChoose(command);
      }
    }
  };

  return (
    <>
      <Input
        ref={fieldRef}
        size="large"
        prefix={<MagnifyingGlassIcon aria-hidden />}
        role="combobox"
        aria-label={text.title}
        aria-expanded
        aria-autocomplete="list"
        aria-controls={`${id}-list`}
        aria-activedescendant={commands.length > 0 ? optionId(active) : undefined}
        placeholder={text.placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={handleKeyDown}
      />
      <div id={`${id}-list`} role="listbox" aria-label={text.title} className={styles.list}>
        {groups.map(({ title, entries, from }) => (
          <div key={title} role="group" aria-labelledby={`${id}-${title}`}>
            <div id={`${id}-${title}`} role="presentation" className={styles.group}>
              {title}
            </div>
            {entries.map((command, position) => {
              const index = from + position;
              const selected = index === active;
              return (
                <div
                  key={command.to.to}
                  id={optionId(index)}
                  ref={selected ? reveal : undefined}
                  role="option"
                  aria-selected={selected}
                  className={styles.option}
                  // The focus stays in the field.
                  onMouseDown={(event) => {
                    event.preventDefault();
                  }}
                  onMouseMove={() => {
                    setActive(index);
                  }}
                  onClick={() => {
                    onChoose(command);
                  }}
                >
                  <command.Icon aria-hidden weight={pictureWeight} className={styles.icon} />
                  <span>{command.label}</span>
                  {command.module !== undefined && (
                    <>
                      {/* Without it the name read out runs the two words together. */}{' '}
                      <span className={styles.module}>{command.module}</span>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div role="status" className={styles.none}>
        {commands.length === 0 && text.none(query.trim())}
      </div>
    </>
  );
}
