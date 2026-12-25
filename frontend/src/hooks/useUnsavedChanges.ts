import { useBlocker } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

export interface UnsavedChanges {
  /** Whether the question is open. */
  asking: boolean;
  /** Lanjut mengisi: nothing is left or closed. */
  stay: () => void;
  /** Buang perubahan: what was asked for goes on. */
  discard: () => void;
  /** Closes what holds the input, asking first when the input has changed. */
  guard: (close: () => void) => void;
  /**
   * Tells that what was typed is saved: a leaving held by the question goes on, as nothing would
   * be lost, and `close` takes away what holds the input. True when there was a leaving, and when
   * what held the input is already gone, so the caller sends the User nowhere else; `close` is not
   * run then, as another may stand in its place.
   */
  saved: (close?: () => void) => boolean;
}

interface UnsavedChangesOptions {
  /**
   * Set once a save went through with the input still on the screen, showing what is now saved: a
   * leaving the question holds goes on as soon as nothing changed is left.
   */
  savedInPlace?: boolean;
}

/**
 * Asks before input that has changed is lost: on leaving the page (a link, the menu, the browser's
 * back and forward buttons), on closing the tab (the browser's own question), and on closing what
 * holds it through `guard`. Input that has not changed is left without a question. A navigation
 * made with `ignoreBlocker`, such as the one after a save, is not asked about.
 */
export function useUnsavedChanges(
  changed: boolean,
  { savedInPlace = false }: UnsavedChangesOptions = {},
): UnsavedChanges {
  // What waits for the answer to close, when the input is left without leaving the page.
  const [closing, setClosing] = useState<{ close: () => void }>();
  const leaving = useBlocker({
    shouldBlockFn: () => changed,
    // Left at its default, the browser would ask on every close of the tab.
    enableBeforeUnload: changed,
    withResolver: true,
  });
  // The leaving now held, and whether the input is off the screen, for who asks later.
  const held = useRef<(() => void) | undefined>(undefined);
  const gone = useRef(false);
  useEffect(() => {
    held.current = leaving.proceed;
  }, [leaving.proceed]);
  useEffect(() => {
    if (savedInPlace && !changed) {
      held.current?.();
    }
  }, [savedInPlace, changed]);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      // With the input off the screen there is nothing left to keep, so the leaving it held goes
      // on. Left unanswered, the address and the page would disagree.
      held.current?.();
    };
  }, []);
  return {
    asking: closing !== undefined || leaving.status === 'blocked',
    stay: () => {
      setClosing(undefined);
      leaving.reset?.();
    },
    discard: () => {
      setClosing(undefined);
      closing?.close();
      leaving.proceed?.();
    },
    guard: (close: () => void) => {
      if (changed) {
        setClosing({ close });
      } else {
        close();
      }
    },
    saved: (close) => {
      const proceed = held.current;
      proceed?.();
      if (!gone.current) {
        close?.();
      }
      return proceed !== undefined || gone.current;
    },
  };
}
