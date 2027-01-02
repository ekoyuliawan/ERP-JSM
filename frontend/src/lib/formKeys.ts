// Filling in a document form from the keyboard: Enter takes what is in an isian and goes on to
// the next one, and never saves; Tab always moves with one press.
import type { KeyboardEvent } from 'react';

const isian = 'input:not([type="hidden"]), textarea';
const reachable = `${isian}, button, a[href]`;
// The buttons that empty a filled list or date: Tab would stop there on its way to the next isian.
const emptying = '.ant-select-clear, .ant-picker-clear';

function under(form: Element, selector: string): HTMLElement[] {
  return [...form.querySelectorAll<HTMLElement>(selector)].filter(
    (element) => element.tabIndex >= 0 && !element.matches(':disabled'),
  );
}

/** The isian of `element`, in the order on screen. */
export function isianOf(element: Element): HTMLElement[] {
  return under(element, isian);
}

function isOpenList(element: Element): boolean {
  return element.getAttribute('aria-expanded') === 'true';
}

function isList(element: Element): boolean {
  return element.getAttribute('role') === 'combobox' && element.closest('.ant-select') !== null;
}

/** The open list whose highlight the User moved with the arrows, so Tab takes it. */
const arrowed = new WeakSet<Element>();

function isPlain(event: KeyboardEvent): boolean {
  return !(event.ctrlKey || event.metaKey || event.altKey || event.nativeEvent.isComposing);
}

/**
 * The form's onKeyDownCapture: what has to be said before a list or a text of several lines
 * reads the key. `atEnd` is called for an Enter on the last isian.
 */
export function beforeIsian(event: KeyboardEvent<HTMLElement>, atEnd: () => void): void {
  const { target, currentTarget: form, key } = event;
  // A dropdown or calendar sits outside the form, though its keys bubble here.
  if (!(target instanceof HTMLElement) || !form.contains(target) || !isPlain(event)) {
    return;
  }
  const list = isList(target);
  if (list && isOpenList(target)) {
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      arrowed.add(target);
    }
    // An open list takes its highlighted choice on Tab and keeps the focus. Only what the User
    // typed or moved to is taken; a list merely passed through is left alone.
    if (key === 'Tab' && !arrowed.has(target) && (target as HTMLInputElement).value === '') {
      event.stopPropagation();
      tabOn(event, form, target);
    }
    return;
  }
  if (list) {
    arrowed.delete(target);
  }
  const takesEnter = list || (target instanceof HTMLTextAreaElement && !event.shiftKey);
  if (key === 'Enter' && takesEnter) {
    event.preventDefault();
    event.stopPropagation();
    goOn(form, target, atEnd);
  }
}

/** The form's onKeyDown: what follows once the isian has read the key. */
export function afterIsian(event: KeyboardEvent<HTMLElement>, atEnd: () => void): void {
  const { target, currentTarget: form, key } = event;
  const isIsian = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
  if (!isIsian || !form.contains(target) || !isPlain(event)) {
    return;
  }
  if (key === 'Enter' && !event.shiftKey) {
    if (!isList(target)) {
      // Else the browser types the Enter into what has the focus next, a new line in a Catatan.
      event.preventDefault();
      goOn(form, target, atEnd);
      return;
    }
    // Choosing may put the value chosen in the list's place, so what follows is noted first.
    const all = isianOf(form);
    const next = all[all.indexOf(target) + 1];
    onceClosed(target, () => {
      if (document.activeElement === target) {
        goOn(form, target, atEnd);
      } else if (!target.isConnected && document.activeElement === document.body) {
        if (next !== undefined) {
          arriveAt(next);
        }
      }
    });
  } else if (key === 'Tab') {
    tabOn(event, form, target);
  }
}

/**
 * Runs `then` once the list has closed, and not at all if it stays open. AntD closes it a task
 * after the key, and React draws that later still, so one timer may run too early: it looks every
 * 10 ms and gives up after some 200, well past what closing takes.
 */
function onceClosed(list: Element, then: () => void, looks = 20): void {
  setTimeout(() => {
    if (!list.isConnected || !isOpenList(list)) {
      then();
    } else if (looks > 1) {
      onceClosed(list, then, looks - 1);
    }
  }, 10);
}

/**
 * Moves the focus as Tab does, past the buttons that empty a list or date, also when an open list
 * took its choice and held the focus back. Past the last stop the browser is left to it.
 */
function tabOn(event: KeyboardEvent, form: Element, from: HTMLElement): void {
  const stops = under(form, reachable).filter((element) => element.closest(emptying) === null);
  const next = stops[stops.indexOf(from) + (event.shiftKey ? -1 : 1)];
  if (next !== undefined) {
    event.preventDefault();
    arriveAt(next);
  }
}

/** Focuses `next` with what it holds selected, as the browser's own Tab does: typing replaces it. */
function arriveAt(next: HTMLElement): void {
  next.focus();
  if (next instanceof HTMLInputElement || next instanceof HTMLTextAreaElement) {
    next.select();
  }
}

function goOn(form: Element, from: HTMLElement, atEnd: () => void): void {
  const all = isianOf(form);
  // A grid with more isian under it ends where it ends: Enter past it adds its next row.
  const grid = from.closest('[data-own-end]');
  const next =
    grid !== null && isianOf(grid).at(-1) === from ? undefined : all[all.indexOf(from) + 1];
  if (next === undefined) {
    atEnd();
  } else {
    arriveAt(next);
  }
}

/** The inputs of a dialog that can be typed in. */
export const enabledInputs = 'input:not([type="hidden"]):enabled, textarea:enabled, select:enabled';
